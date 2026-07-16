#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

pub use pallet::*;

#[cfg(test)]
mod mock;

#[cfg(test)]
mod tests;

#[frame_support::pallet]
pub mod pallet {
    use super::*;
    use frame_support::{Blake2_128Concat, pallet_prelude::*};
    use frame_system::pallet_prelude::*;
    use pallet_permissions::{self, OrganizationType};
    use pallet_pharma_product::{self, BatchStatus};
    use alloc::vec::Vec;

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum TransferStatus {
        Pending,
        Accepted,
        Rejected,
    }
    
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    #[scale_info(skip_type_params(T))]
    pub struct CustodyTransfer<T: Config> {
        pub transfer_id: u64,
        pub batch_id: u64,
        pub from_org_id: u64,
        /// The specific account that called initiate_transfer. Stored for audit
        /// purposes — from_org_id tells you which org, this tells you which
        /// individual account within that org triggered the transfer.
        pub from_account_id: T::AccountId,
        pub to_org_id: u64,
        /// The specific account that called accept_transfer. None until accepted.
        /// Paired with accepted_at to give a complete acceptance audit record.
        pub accepted_by_account_id: Option<T::AccountId>,
        pub initiated_at: BlockNumberFor<T>,
        pub accepted_at: Option<BlockNumberFor<T>>,
        pub rejected_at: Option<BlockNumberFor<T>>,
        pub status: TransferStatus,
        pub prev_batch_status: BatchStatus,
        pub notes: BoundedVec<u8, ConstU32<256>>,
        pub rejection_reason: Option<BoundedVec<u8, ConstU32<256>>>,
    }

    #[pallet::pallet]
    pub struct Pallet<T>(_);

    #[pallet::config]
    pub trait Config: frame_system::Config + pallet_permissions::Config + pallet_pharma_product::Config {
        type RuntimeEvent: From<Event<Self>> + IsType<<Self as frame_system::Config>::RuntimeEvent>;
    }

    // Storage items will go here
    #[pallet::storage]
    #[pallet::getter(fn next_transfer_id)]
    pub type NextTransferId<T> = StorageValue<_, u64, ValueQuery>;

     /// Transfers by ID
    #[pallet::storage]
    #[pallet::getter(fn transfers)]
    pub type Transfers<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // transfer_id
        CustodyTransfer<T>,
        OptionQuery,
    >;

    #[pallet::storage]
    #[pallet::getter(fn pending_transfers_for)]
    pub type PendingTransfersFor<T: Config> = StorageMap<
       _, 
       Blake2_128Concat,
       u64, // recipient orge id,
       BoundedVec<u64, ConstU32<100>>, // transfer ids
       ValueQuery,
    >;

    #[pallet::storage]
    #[pallet::getter(fn transfer_history)]
    pub type TransferHistory<T: Config> = StorageMap<
       _, 
       Blake2_128Concat,
       u64, // batch id,
       BoundedVec<u64, ConstU32<100>>, // transfer ids
       ValueQuery,
    >;

    // Events
    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        /// Placeholder event
        TransferInitiated {
            transfer_id: u64,
            batch_id: u64,
            from_org_id: u64,
            to_org_id: u64,
            /// The account that initiated — carried in the event so off-chain
            /// indexers don't have to fetch the transfer record to get this.
            initiated_by: T::AccountId,
        },

        TransferAccepted {
            transfer_id: u64,
            batch_id: u64,
            by_org_id: u64,
            /// The account that accepted.
            accepted_by: T::AccountId,
        },

        TransferRejected {
            transfer_id: u64,
            batch_id: u64,
            by_org_id: u64
        }
    }

    // Errors
     #[pallet::error]
    pub enum Error<T> {
        /// Transfer not found
        TransferNotFound,
        /// Batch not found
        BatchNotFound,
        /// Not the current custodian of the batch
        NotCustodian,
        /// Not the designated recipient
        NotRecipient,
        /// Transfer already processed (accepted or rejected)
        TransferAlreadyProcessed,
        /// Batch status doesn't allow transfer
        InvalidBatchStatus,
        /// Recipient organization not found
        RecipientNotFound,
        /// Recipient organization is suspended
        RecipientSuspended,
        /// Notes or reason too long
        ValueTooLong,
        /// Too many pending transfers
        TooManyPendingTransfers,
        /// Too many transfers in history
        TooManyTransfers,
        /// Cannot transfer to self
        CannotTransferToSelf,
        /// Organization not registered
        OrganizationNotFound,
        /// Transfer direction is not permitted for these organization types
        /// (e.g. Pharmacy → Manufacturer, or Pharmacy initiating any transfer)
        InvalidTransferDirection,
    }
    // Dispatchable functions (extrinsics)
    #[pallet::call]
    impl<T: Config> Pallet<T> {
        #[pallet::call_index(0)]
        #[pallet::weight(10_000)]
        pub fn initiate_transfer(
            origin: OriginFor<T>, 
            batch_id: u64,
            to_org_id: u64,
            notes: Vec<u8>
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            let from_org_id = pallet_pharma_product::Pallet::<T>::ensure_is_custodian(&who, batch_id)?;

            ensure!(from_org_id != to_org_id, Error::<T>::CannotTransferToSelf);

            // Validate supply chain direction before touching any other storage.
            // Fetch both org types and check against the permitted topology.
            let from_org = pallet_permissions::Pallet::<T>::organizations(from_org_id)
                .ok_or(Error::<T>::OrganizationNotFound)?;
            let to_org_for_direction = pallet_permissions::Pallet::<T>::organizations(to_org_id)
                .ok_or(Error::<T>::RecipientNotFound)?;

            ensure!(
                Self::is_valid_transfer_direction(&from_org.org_type, &to_org_for_direction.org_type),
                Error::<T>::InvalidTransferDirection
            );

            // Reuse the org we already fetched — no need to hit storage again.
            ensure!(
                to_org_for_direction.status == pallet_permissions::OrganizationStatus::Active,
                Error::<T>::RecipientSuspended
            );

            let batch = pallet_pharma_product::Pallet::<T>::batches(batch_id)
               .ok_or(Error::<T>::BatchNotFound)?;

            // Only allow initiating from Active — InTransit means a transfer is already pending
            ensure!(
                batch.status == BatchStatus::Active,
                Error::<T>::InvalidBatchStatus
            );

            let bounded_notes = BoundedVec::<u8, ConstU32<256>>::try_from(notes)
               .map_err(|_| Error::<T>::ValueTooLong)?;

            let transfer_id = NextTransferId::<T>::get();
            let current_block = frame_system::Pallet::<T>::block_number();

            let transfer = CustodyTransfer {
                transfer_id,
                batch_id,
                to_org_id,
                from_org_id,
                from_account_id: who.clone(),
                accepted_by_account_id: None,
                initiated_at: current_block,
                accepted_at: None,
                rejected_at: None,
                status: TransferStatus::Pending,
                prev_batch_status: batch.status.clone(),
                notes: bounded_notes,
                rejection_reason: None,
            };

            Transfers::<T>::insert(transfer_id, transfer);

            PendingTransfersFor::<T>::try_mutate(to_org_id, |transfers| {
                transfers.try_push(transfer_id)
                    .map_err(|_| Error::<T>::TooManyPendingTransfers)
            })?;

            TransferHistory::<T>::try_mutate(batch_id, |history| {
                history.try_push(transfer_id)
                  .map_err(|_| Error::<T>::TooManyTransfers)
            })?;

            pallet_pharma_product::Pallet::<T>::mark_in_transit(batch_id, transfer_id)?;

            NextTransferId::<T>::put(transfer_id + 1);

            // Emit event
            Self::deposit_event(Event::TransferInitiated { transfer_id, batch_id, from_org_id, to_org_id, initiated_by: who });

            Ok(())
        }

        #[pallet::call_index(1)]
        #[pallet::weight(10)]
        pub fn accept_transfer(
            origin: OriginFor<T>,
            transfer_id: u64,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Get caller's organization
            let recipient_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            // Get transfer
            let mut transfer = Transfers::<T>::get(transfer_id)
                .ok_or(Error::<T>::TransferNotFound)?;

            // Verify caller is the recipient
            ensure!(
                transfer.to_org_id == recipient_org_id,
                Error::<T>::NotRecipient
            );

            // Verify transfer is still pending
            ensure!(
                transfer.status == TransferStatus::Pending,
                Error::<T>::TransferAlreadyProcessed
            );

            let current_block = frame_system::Pallet::<T>::block_number();

            // Update transfer
            transfer.status = TransferStatus::Accepted;
            transfer.accepted_at = Some(current_block);
            transfer.accepted_by_account_id = Some(who.clone());
            Transfers::<T>::insert(transfer_id, transfer.clone());

            // Remove from pending transfers
            PendingTransfersFor::<T>::mutate(recipient_org_id, |transfers| {
                if let Some(pos) = transfers.iter().position(|&id| id == transfer_id) {
                    transfers.swap_remove(pos);
                }
            });

            // Update batch custodian and reset status to Active atomically
            pallet_pharma_product::Pallet::<T>::complete_transfer(
                transfer.batch_id,
                transfer.to_org_id,
                transfer_id,
            )?;

            // Emit event
            Self::deposit_event(Event::TransferAccepted {
                transfer_id,
                batch_id: transfer.batch_id,
                by_org_id: recipient_org_id,
                accepted_by: who,
            });

            Ok(())
        }

        #[pallet::call_index(2)]
        #[pallet::weight(10)]
        pub fn reject_transfer(
            origin: OriginFor<T>,
            transfer_id: u64,
            reason: Vec<u8>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            let recipient_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
               .ok_or(Error::<T>::OrganizationNotFound)?;

            let mut transfer = Transfers::<T>::get(transfer_id)
               .ok_or(Error::<T>::TransferNotFound)?;

            ensure!(transfer.to_org_id == recipient_org_id, Error::<T>::NotRecipient);

            ensure!(
                transfer.status == TransferStatus::Pending,
                Error::<T>::TransferAlreadyProcessed
            );

            let bounded_reason = BoundedVec::<u8, ConstU32<256>>::try_from(reason)
               .map_err(|_| Error::<T>::ValueTooLong)?;

            let current_block = frame_system::Pallet::<T>::block_number();

            transfer.status = TransferStatus::Rejected;
            transfer.rejected_at = Some(current_block);
            transfer.rejection_reason = Some(bounded_reason);
            Transfers::<T>::insert(transfer_id, transfer.clone());

            PendingTransfersFor::<T>::mutate(recipient_org_id, |transfers| {
                if let Some(pos) = transfers.iter().position(|&id| id == transfer_id) {
                    transfers.swap_remove(pos);
                }
            });

            pallet_pharma_product::Pallet::<T>::restore_after_rejection(
                transfer.batch_id,
                transfer.prev_batch_status.clone(),
                transfer_id,
            )?;

            Self::deposit_event(Event::TransferRejected {
                transfer_id,
                batch_id: transfer.batch_id,
                by_org_id: recipient_org_id,
            });

            Ok(())
        }
    }

    impl<T: Config> Pallet<T> {
        /// Returns true if the supply chain topology permits a transfer from
        /// `from_type` to `to_type`.
        ///
        /// Valid directions:
        ///   Manufacturer → Manufacturer | Distributor
        ///   Distributor  → Distributor  | Pharmacy
        ///   Pharmacy     → (no outgoing transfers — dispense only)
        ///   Regulator    → (no outgoing transfers — inspects in place)
        pub fn is_valid_transfer_direction(
            from: &OrganizationType,
            to: &OrganizationType,
        ) -> bool {
            match from {
                OrganizationType::Manufacturer => matches!(
                    to,
                    OrganizationType::Manufacturer | OrganizationType::Distributor
                ),
                OrganizationType::Distributor => matches!(
                    to,
                    OrganizationType::Distributor | OrganizationType::Pharmacy
                ),
                _ => false,
            }
        }

        /// Get transfer by ID
        pub fn get_transfer(transfer_id: u64) -> Option<CustodyTransfer<T>> {
            Transfers::<T>::get(transfer_id)
        }

        /// Check if transfer exists
        pub fn transfer_exists(transfer_id: u64) -> bool {
            Transfers::<T>::contains_key(transfer_id)
        }

        /// Get all pending transfers for an organization
        pub fn get_pending_transfers(org_id: u64) -> Vec<u64> {
            PendingTransfersFor::<T>::get(org_id).into_inner()
        }

        /// Get transfer history for a batch
        pub fn get_transfer_history_for_batch(batch_id: u64) -> Vec<u64> {
            TransferHistory::<T>::get(batch_id).into_inner()
        }

        /// Get complete custody chain for a batch
        pub fn get_custody_chain(batch_id: u64) -> Vec<CustodyTransfer<T>> {
            let history = Self::get_transfer_history_for_batch(batch_id);
            history.iter()
                .filter_map(|&id| Self::get_transfer(id))
                .collect()
        }

        /// Check if batch has pending transfer
        pub fn has_pending_transfer(batch_id: u64) -> bool {
            let history = Self::get_transfer_history_for_batch(batch_id);
            history.iter()
                .filter_map(|&id| Self::get_transfer(id))
                .any(|t| t.status == TransferStatus::Pending)
        }

        /// Get current pending transfer for batch (if any)
        pub fn get_pending_transfer_for_batch(batch_id: u64) -> Option<CustodyTransfer<T>> {
            let history = Self::get_transfer_history_for_batch(batch_id);
            history.iter()
                .filter_map(|&id| Self::get_transfer(id))
                .find(|t| t.status == TransferStatus::Pending)
        }
    }
}