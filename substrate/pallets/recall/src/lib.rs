#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod mock;

pub use pallet::*;

#[frame_support::pallet]
pub mod pallet {
    use frame_support::{Blake2_128Concat, dispatch::DispatchResult, pallet_prelude::{OptionQuery, ValueQuery, *}};
    use frame_system::pallet_prelude::{OriginFor, *};
    use pallet_pharma_product::{self};
    use pallet_permissions::{self, OrganizationType};
    use alloc::vec::Vec;
    use alloc::collections::BTreeMap;

    // ===== DATA STRUCTURES =====

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum RecallClass {
        ClassI,
        ClassII,
        ClassIII,
    }

    // Should also add Market Authorization Holder
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum InitiatorType {
        Manufacturer,
        Regulator,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum RecallStatus {
        Recalled,
        Completed,
        Terminated,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    #[scale_info(skip_type_params(T))]
    pub struct RecallRecord<T: Config> {
        pub recall_id: u64,
        pub product_id: u64,
        pub affected_batches: BoundedVec<u64, ConstU32<50>>,
        pub class: RecallClass,
        pub reason: BoundedVec<u8, ConstU32<512>>,
        pub initiator_type: InitiatorType,
        pub initiated_by_account: T::AccountId,
        pub initiated_by_org: u64,
        pub status: RecallStatus,
        pub total_recalled_quantity: u32,
        pub initiated_at: BlockNumberFor<T>,
        pub terminated_at: Option<BlockNumberFor<T>>,
        pub termination_notes: Option<BoundedVec<u8, ConstU32<512>>>,
    }

    /// Per-org durable recall notification.
    ///
    /// Written when a recall fires. Survives node downtime — an org that was
    /// offline during the recall can query this on reconnect and see exactly
    /// which of their batches are affected without scanning all chain events.
    ///
    /// `affected_batch_ids` contains only the batches THIS org holds, not the
    /// full recall batch list.
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    #[scale_info(skip_type_params(T))]
    pub struct RecallNotification<T: Config> {
        pub recall_id: u64,
        pub product_id: u64,
        /// Only the batch IDs held by this org at the time of the recall.
        pub affected_batch_ids: BoundedVec<u64, ConstU32<50>>,
        pub class: RecallClass,
        pub notified_at: BlockNumberFor<T>,
        /// Flipped to true when the org calls acknowledge_recall_notification.
        /// Creates an on-chain audit record of receipt — regulatory value.
        pub acknowledged: bool,
    }

    // ===== PALLET =====

    #[pallet::pallet]
    pub struct Pallet<T>(_);

    // ===== CONFIG =====

    #[pallet::config]
    pub trait Config: frame_system::Config + pallet_pharma_product::Config + pallet_permissions::Config {
        type RuntimeEvent: From<Event<Self>> + IsType<<Self as frame_system::Config>::RuntimeEvent>;
    }

    // ===== STORAGE =====

    #[pallet::storage]
    #[pallet::getter(fn next_recall_id)]
    pub type NextRecallId<T> = StorageValue<_, u64, ValueQuery>;

    #[pallet::storage]
    #[pallet::getter(fn recalls)]
    pub type Recalls<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64, // recall_id
        RecallRecord<T>,
        OptionQuery,
    >;

    #[pallet::storage]
    #[pallet::getter(fn recalls_by_product)]
    pub type RecallsByProduct<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64, // product_id
        BoundedVec<u64, ConstU32<100>>,
        ValueQuery,
    >;

    /// Durable per-org recall notifications.
    ///
    /// Key: (org_id, recall_id)
    /// Written atomically with the recall — one entry per unique custodian org,
    /// containing only the batches that org holds.
    ///
    /// Query pattern for clients on reconnect:
    ///   RecallNotifications::iter_prefix(my_org_id)
    ///     .filter(|(_, n)| !n.acknowledged)
    ///
    // TODO(production): add a storage expiry or cleanup extrinsic — acknowledged
    // notifications accumulate indefinitely. Consider pruning after N blocks post-
    // acknowledgement, or after the recall is Terminated/Completed.
    #[pallet::storage]
    #[pallet::getter(fn recall_notifications)]
    pub type RecallNotifications<T: Config> = StorageDoubleMap<
        _,
        Blake2_128Concat,
        u64, // org_id
        Blake2_128Concat,
        u64, // recall_id
        RecallNotification<T>,
        OptionQuery,
    >;

    // ===== EVENTS =====

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        /// A recall was initiated for specific batch IDs.
        /// `custodian_org_ids` lists who holds the affected batches at the time
        /// of recall — node clients use this for real-time WebSocket filtering.
        /// `RecallNotifications` storage is the durable fallback for offline nodes.
        RecallInitiated {
            recall_id: u64,
            product_id: u64,
            class: RecallClass,
            initiator_type: InitiatorType,
            initiated_by: T::AccountId,
            affected_batches: BoundedVec<u64, ConstU32<50>>,
            custodian_org_ids: BoundedVec<u64, ConstU32<1000>>,
        },
        RecallCompleted {
            recall_id: u64,
        },
        /// A regulator closed a recall process. Individual batch statuses
        /// are unaffected — Recalled is terminal on batches.
        RecallTerminated {
            recall_id: u64,
            terminated_by: T::AccountId,
            termination_notes: BoundedVec<u8, ConstU32<512>>,
        },
        /// An org acknowledged a recall notification on-chain.
        /// Creates an auditable record that the org received and acted on
        /// the recall — relevant for NAFDAC compliance audits.
        RecallNotificationAcknowledged {
            recall_id: u64,
            org_id: u64,
            acknowledged_by: T::AccountId,
        },
    }

    // ===== ERRORS =====

    #[pallet::error]
    pub enum Error<T> {
        /// Recall record not found
        RecallNotFound,
        /// Product not found
        ProductNotFound,
        /// Batch not found — one of the supplied batch IDs does not exist
        BatchNotFound,
        /// Caller is not the product's manufacturer and not a regulator
        NotAuthorized,
        /// Caller is not a regulator
        NotARegulator,
        /// The recall is already terminated
        RecallAlreadyTerminated,
        /// Reason or notes field exceeds the maximum length
        TextTooLong,
        /// Too many recalls for this product
        TooManyRecalls,
        /// Too many recalls exist (counter overflow)
        TooManyRecallsTotal,
        /// The supplied batch does not belong to the recalled product
        BatchProductMismatch,
        // TODO(production): replace initiate_product_recall with a paginated
        // approach — e.g. initiate_product_recall creates the RecallRecord,
        // then recall_batch_chunk(recall_id, batch_ids: BoundedVec<u64, ConstU32<50>>)
        // is called repeatedly until all batches are covered. Each chunk has an
        // honest fixed weight and the block scheduler can pack blocks tightly.
        TooManyBatchesForProductRecall,
        /// Reconciliation quantities do not sum to total recalled quantity
        ReconciliationFailed,
        /// No recall notification found for this org and recall_id
        NotificationNotFound,
        /// Notification has already been acknowledged
        AlreadyAcknowledged,
    }

    // ===== EXTRINSICS =====

    #[pallet::call]
    impl<T: Config> Pallet<T> {

        /// Initiate a recall for a specific list of batch IDs.
        ///
        /// Callable by the product's manufacturer OR any regulator.
        /// Atomically:
        ///   1. Validates all batch IDs belong to the product
        ///   2. Sets each batch to Recalled via pharma-product internal API
        ///   3. Writes one RecallNotification per unique custodian org
        ///   4. Emits RecallInitiated with custodian_org_ids for real-time subscribers
        #[pallet::call_index(0)]
        #[pallet::weight({
            let n = affected_batches.len() as u64;
            // 1 read for org, n reads to validate batches, n reads + n writes to
            // recall batches, n writes for notifications, 2 writes for record + index.
            T::DbWeight::get().reads_writes(1 + n * 2, n * 2 + 2)
        })]
        pub fn initiate_recall(
            origin: OriginFor<T>,
            product_id: u64,
            affected_batches: BoundedVec<u64, ConstU32<50>>,
            class: RecallClass,
            reason: Vec<u8>,
        ) -> DispatchResultWithPostInfo {
            let who = ensure_signed(origin)?;

            let org = pallet_permissions::Pallet::<T>::get_org_by_account(&who)
                .ok_or(Error::<T>::NotAuthorized)?;

            ensure!(
                org.org_type == OrganizationType::Manufacturer
                    || org.org_type == OrganizationType::Regulator,
                Error::<T>::NotAuthorized
            );

            let initiator_type = if org.org_type == OrganizationType::Regulator {
                InitiatorType::Regulator
            } else {
                InitiatorType::Manufacturer
            };

            // Manufacturers can only recall their own products
            if initiator_type == InitiatorType::Manufacturer {
                let product = pallet_pharma_product::Pallet::<T>::get_product(product_id)
                    .ok_or(Error::<T>::ProductNotFound)?;
                ensure!(product.manufacturer_org_id == org.org_id, Error::<T>::NotAuthorized);
            }

            let bounded_reason = BoundedVec::<u8, ConstU32<512>>::try_from(reason)
                .map_err(|_| Error::<T>::TextTooLong)?;

            // Validate all batch IDs belong to the product before mutating anything
            for &batch_id in affected_batches.iter() {
                let batch = pallet_pharma_product::Pallet::<T>::get_batch(batch_id)
                    .ok_or(Error::<T>::BatchNotFound)?;
                ensure!(batch.product_id == product_id, Error::<T>::BatchProductMismatch);
            }

            let recall_id = NextRecallId::<T>::get();
            let current_block = frame_system::Pallet::<T>::block_number();
            let batch_count = affected_batches.len() as u64;

            // Build org_id → [batch_ids] map for notification deduplication.
            // Multiple batches at the same org produce one notification, not many.
            // BTreeMap gives deterministic iteration order, important for consistent
            // storage writes across all nodes.
            let mut org_batch_map: BTreeMap<u64, Vec<u64>> = BTreeMap::new();
            let mut custodian_org_ids: BoundedVec<u64, ConstU32<1000>> = BoundedVec::new();
            let mut total_recalled: u32 = 0;

            for &batch_id in affected_batches.iter() {
                let batch = pallet_pharma_product::Pallet::<T>::get_batch(batch_id)
                    .ok_or(Error::<T>::BatchNotFound)?;

                let custodian = batch.current_custodian_org_id;
                let _ = custodian_org_ids.try_push(custodian);

                org_batch_map
                    .entry(custodian)
                    .or_insert_with(Vec::new)
                    .push(batch_id);

                pallet_pharma_product::Pallet::<T>::internal_set_recalled(
                    batch_id,
                    org.org_id,
                    // recall_id,
                )?;

                total_recalled = total_recalled
                    .checked_add(batch.quantity)
                    .ok_or(Error::<T>::ReconciliationFailed)?;
            }

            // Write one durable notification per unique custodian org
            let unique_org_count = org_batch_map.len() as u64;
            for (custodian_org_id, batch_ids) in org_batch_map {
                let bounded_ids: BoundedVec<u64, ConstU32<50>> =
                    batch_ids.try_into().unwrap_or_default();

                RecallNotifications::<T>::insert(
                    custodian_org_id,
                    recall_id,
                    RecallNotification {
                        recall_id,
                        product_id,
                        affected_batch_ids: bounded_ids,
                        class: class.clone(),
                        notified_at: current_block,
                        acknowledged: false,
                    },
                );
            }

            let record = RecallRecord {
                recall_id,
                product_id,
                affected_batches: affected_batches.clone(),
                initiated_by_org: org.org_id,
                initiated_by_account: who.clone(),
                initiator_type: initiator_type.clone(),
                class: class.clone(),
                reason: bounded_reason,
                initiated_at: current_block,
                status: RecallStatus::Recalled,
                terminated_at: None,
                termination_notes: None,
                total_recalled_quantity: total_recalled,
            };

            Recalls::<T>::insert(recall_id, record);
            RecallsByProduct::<T>::try_mutate(product_id, |ids| {
                ids.try_push(recall_id).map_err(|_| Error::<T>::TooManyRecalls)
            })?;
            NextRecallId::<T>::put(recall_id + 1);

            Self::deposit_event(Event::RecallInitiated {
                recall_id,
                product_id,
                class,
                initiator_type,
                initiated_by: who,
                affected_batches,
                custodian_org_ids,
            });

            // Actual weight: 1 org read + 2 reads per batch (validate + recall) +
            // unique_org_count notification writes + 2 for record + index
            Ok(Some(T::DbWeight::get().reads_writes(
                1 + batch_count * 2,
                batch_count + unique_org_count + 2,
            )).into())
        }

        /// Submit reconciliation after a recall.
        ///
        /// Manufacturer only. Reports how many units were physically recovered
        /// (quarantined) vs. already consumed before the recall. The chain
        /// verifies quarantined + consumed == total_recalled_quantity.
        #[pallet::call_index(1)]
        #[pallet::weight(T::DbWeight::get().reads_writes(2, 1))]
        pub fn submit_reconciliation(
            origin: OriginFor<T>,
            recall_id: u64,
            quarantined_quantity: u32,
            consumed_quantity: u32,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            let mut recall_record = Recalls::<T>::get(recall_id)
                .ok_or(Error::<T>::RecallNotFound)?;

            let product = pallet_pharma_product::Pallet::<T>::get_product(recall_record.product_id)
                .ok_or(Error::<T>::ProductNotFound)?;

            let org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::NotAuthorized)?;

            ensure!(product.manufacturer_org_id == org_id, Error::<T>::NotAuthorized);

            // checked_add guards against u32 overflow on adversarial inputs
            let total = quarantined_quantity
                .checked_add(consumed_quantity)
                .ok_or(Error::<T>::ReconciliationFailed)?;

            ensure!(
                total == recall_record.total_recalled_quantity,
                Error::<T>::ReconciliationFailed
            );

            recall_record.status = RecallStatus::Completed;
            Recalls::<T>::insert(recall_id, recall_record);

            Self::deposit_event(Event::RecallCompleted { recall_id });

            Ok(())
        }

        /// Terminate a recall process.
        ///
        /// Regulator only. Marks the RecallRecord as Terminated with mandatory
        /// notes explaining why the recall is closed. Does NOT un-recall any
        /// batches — Recalled is terminal on individual batches and cannot be
        /// reversed.
        #[pallet::call_index(2)]
        #[pallet::weight(T::DbWeight::get().reads_writes(1, 1))]
        pub fn terminate_recall(
            origin: OriginFor<T>,
            recall_id: u64,
            termination_notes: Vec<u8>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            ensure!(
                pallet_permissions::Pallet::<T>::is_regulator(&who),
                Error::<T>::NotARegulator
            );

            let bounded_notes = BoundedVec::<u8, ConstU32<512>>::try_from(termination_notes)
                .map_err(|_| Error::<T>::TextTooLong)?;

            let mut record = Recalls::<T>::get(recall_id)
                .ok_or(Error::<T>::RecallNotFound)?;

            ensure!(
                record.status != RecallStatus::Terminated,
                Error::<T>::RecallAlreadyTerminated
            );

            let current_block = frame_system::Pallet::<T>::block_number();
            record.status = RecallStatus::Terminated;
            record.terminated_at = Some(current_block);
            record.termination_notes = Some(bounded_notes.clone());
            Recalls::<T>::insert(recall_id, record);

            Self::deposit_event(Event::RecallTerminated {
                recall_id,
                terminated_by: who,
                termination_notes: bounded_notes,
            });

            Ok(())
        }

        /// Acknowledge a recall notification.
        ///
        /// Callable by any registered account belonging to the affected org.
        /// Flips `acknowledged: true` on the notification and emits an event
        /// that creates an on-chain audit trail of receipt.
        ///
        /// This is separate from submitting reconciliation — acknowledgement
        /// means "we know about this recall and are acting on it". Reconciliation
        /// is the manufacturer reporting final unit counts after recovery.
        #[pallet::call_index(3)]
        #[pallet::weight(T::DbWeight::get().reads_writes(1, 1))]
        pub fn acknowledge_recall_notification(
            origin: OriginFor<T>,
            recall_id: u64,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            let org = pallet_permissions::Pallet::<T>::get_org_by_account(&who)
                .ok_or(Error::<T>::NotAuthorized)?;

            let mut notification =
                RecallNotifications::<T>::get(org.org_id, recall_id)
                    .ok_or(Error::<T>::NotificationNotFound)?;

            ensure!(!notification.acknowledged, Error::<T>::AlreadyAcknowledged);

            notification.acknowledged = true;
            RecallNotifications::<T>::insert(org.org_id, recall_id, notification);

            Self::deposit_event(Event::RecallNotificationAcknowledged {
                recall_id,
                org_id: org.org_id,
                acknowledged_by: who,
            });

            Ok(())
        }
    }
}