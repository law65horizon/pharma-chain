#![cfg_attr(not(feature = "std"), no_std)]

pub use pallet::*;

extern crate alloc;

/// Convenience alias for bounded batch ID vecs used in recall and tests.
// pub type BoundedBatchIds = pallet::BoundedVec<u64, bounded_collections::ConstU32>;

#[cfg(test)]
mod mock;

#[cfg(test)]
mod tests;


#[frame_support::pallet]
pub mod pallet {
    use frame_support::{pallet_prelude::*, traits::UnixTime};
    use frame_system::pallet_prelude::*;
    use pallet_permissions::{self, OrganizationType};
    use alloc::vec::Vec;

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[cfg_attr(feature = "std", derive(serde::Serialize, serde::Deserialize))]
    pub enum BatchStatus {
        Active, 
        InTransit,
        Recalled,
        Quarantined,
        Expired,
        Dispensed
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[scale_info(skip_type_params(T))]
    pub struct DrugProduct<T: Config> {
        pub product_id: u64,
        pub manufacturer_org_id: u64,
        pub generic_name: BoundedVec<u8, ConstU32<128>>,
        pub brand_name: BoundedVec<u8, ConstU32<128>>,
        pub dosage_form: BoundedVec<u8, ConstU32<64>>,
        pub strength: BoundedVec<u8, ConstU32<32>>,
        pub ndc_code: BoundedVec<u8, ConstU32<32>>,
        pub storage_temp_min: i16,
        pub storage_temp_max: i16,
        pub created_at: BlockNumberFor<T>,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[scale_info(skip_type_params(T))]
    pub struct Batch<T: Config> {
        pub batch_id: u64,
        pub product_id: u64,
        pub manufacturing_date: u64,
        pub expiration_date: u64,
        pub quantity: u32,
        pub dispensed_quantity: u32,
        pub manufacturing_facility: BoundedVec<u8, ConstU32<128>>,
        pub current_custodian_org_id: u64,
        pub status: BatchStatus,
        pub created_at: BlockNumberFor<T>
    } 

    #[pallet::pallet]
    pub struct Pallet<T>(_);
    

    #[pallet::config]
    pub trait Config: frame_system::Config  + pallet_permissions::Config {
        type RuntimeEvent: From<Event<Self>> + IsType<<Self as frame_system::Config>::RuntimeEvent>;
        /// Unix timestamp provider. Wired to `pallet_timestamp` in the runtime,
        /// and to a thread-local `MockTime` in tests.
        type UnixTime: UnixTime;
    }

    // ===== STORAGE =====

    /// Counter for product IDs
    #[pallet::storage]
    #[pallet::getter(fn next_product_id)]
    pub type NextProductId<T> = StorageValue<_, u64, ValueQuery>;

    /// Counter for batch IDs
    #[pallet::storage]
    #[pallet::getter(fn next_batch_id)]
    pub type NextBatchId<T> = StorageValue<_, u64, ValueQuery>;

    /// Drug products by ID
    #[pallet::storage]
    #[pallet::getter(fn products)]
    pub type Products<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // product_id
        DrugProduct<T>,
        OptionQuery,
    >;

    /// Batches by ID
    #[pallet::storage]
    #[pallet::getter(fn batches)]
    pub type Batches<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // batch_id
        Batch<T>,
        OptionQuery,
    >;

    /// Products by manufacturer (for easy filtering)
    #[pallet::storage]
    #[pallet::getter(fn products_by_manufacturer)]
    pub type ProductsByManufacturer<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // manufacturer_org_id
        BoundedVec<u64, ConstU32<1000>>,  // product_ids
        ValueQuery,
    >;

    /// Batches by product (for easy filtering)
    #[pallet::storage]
    #[pallet::getter(fn batches_by_product)]
    pub type BatchesByProduct<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // product_id
        BoundedVec<u64, ConstU32<10000>>,  // batch_ids
        ValueQuery,
    >;

    /// Batches by custodian (current inventory)
    #[pallet::storage]
    #[pallet::getter(fn batches_by_custodian)]
    pub type BatchesByCustodian<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // custodian_org_id
        BoundedVec<u64, ConstU32<10000>>,  // batch_ids
        ValueQuery,
    >;

    /// Who triggered a batch status or custodian change — for auditability
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum TriggerSource {
        /// A custodian or regulator called update_batch_status directly
        DirectCall { org_id: u64 },
        /// pallet-custody-transfer marked the batch in-transit
        TransferInitiated { transfer_id: u64 },
        /// pallet-custody-transfer completed a custody handover
        TransferCompleted { transfer_id: u64 },
        /// pallet-custody-transfer restored status after a rejection
        TransferRejected { transfer_id: u64 },
    }

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        /// Product registered [product_id, manufacturer_org_id]
        ProductRegistered {
            product_id: u64,
            manufacturer_org_id: u64,
        },
        /// Batch created [batch_id, product_id, manufacturer_org_id]
        BatchCreated {
            batch_id: u64,
            product_id: u64,
            manufacturer_org_id: u64,
            quantity: u32,
        },
        /// Batch status updated — includes who/what triggered it
        BatchStatusUpdated {
            batch_id: u64,
            old_status: BatchStatus,
            new_status: BatchStatus,
            triggered_by: TriggerSource,
        },
        /// Batch custodian updated [batch_id, old_custodian, new_custodian]
        BatchCustodianUpdated {
            batch_id: u64,
            old_custodian: u64,
            new_custodian: u64,
            triggered_by: TriggerSource,
        },
        /// A regulator flagged a batch for inspection and quarantined it.
        /// The reason is stored on-chain as part of the event so off-chain
        /// indexers can surface it without fetching additional storage.
        BatchFlaggedForInspection {
            batch_id: u64,
            flagged_by: T::AccountId,
            regulator_org_id: u64,
            reason: BoundedVec<u8, ConstU32<256>>,
        },
        /// A regulator released a batch from quarantine back to Active.
        /// Mandatory notes explain what investigation was done and why the
        /// batch is considered safe to return to circulation.
        QuarantineReleased {
            batch_id: u64,
            released_by: T::AccountId,
            regulator_org_id: u64,
            notes: BoundedVec<u8, ConstU32<256>>,
        },
        /// A pharmacy settled a dispensing period for a batch.
        /// `quantity` is the units reported in this settlement call.
        /// `dispensed_quantity` is the running total after this call.
        /// `remaining` is how many units are left undispensed.
        UnitsDispensed {
            batch_id: u64,
            dispensed_by: T::AccountId,
            pharmacy_org_id: u64,
            quantity: u32,
            dispensed_quantity: u32,
            remaining: u32,
        },
    }

    #[pallet::error]
    pub enum Error<T> {
        /// Product not found
        ProductNotFound,
        /// Batch not found
        BatchNotFound,
        /// Only manufacturers can register products
        NotAManufacturer,
        /// Field value too long
        ValueTooLong,
        /// Expiration date must be after manufacturing date
        InvalidExpirationDate,
        /// Quantity must be greater than zero
        InvalidQuantity,
        /// Invalid temperature range
        InvalidTemperatureRange,
        /// Too many products for this manufacturer
        TooManyProducts,
        /// Too many batches
        TooManyBatches,
        /// Batch status doesn't allow this operation
        InvalidBatchStatus,
        /// This status transition is not permitted by the state machine
        InvalidStatusTransition,
        /// Caller does not have the authority required for this transition
        NotAuthorizedForTransition,
        /// Not the current custodian
        NotCustodian,
        /// Organization not found or not active
        OrganizationNotFound,
        /// Caller is not a regulator
        NotARegulator,
        /// A reason or notes field is too long
        ReasonTooLong,
        /// Batch is not in Quarantined status — cannot release
        BatchNotQuarantined,
        /// Caller's organization is not a pharmacy
        NotAPharmacy,
        /// Settlement quantity would exceed the batch's total quantity
        QuantityExceedsAvailable,
        /// Batch has passed its expiration date and can no longer be transferred or dispensed
        BatchExpired,
    }

    #[pallet::call]
    impl<T: Config> Pallet<T> {
        /// Register a new drug product
        /// 
        /// Only manufacturers can call this
        #[pallet::call_index(0)]
        #[pallet::weight(10_000)]
        pub fn register_product(
            origin: OriginFor<T>,
            generic_name: Vec<u8>,
            brand_name: Vec<u8>,
            dosage_form: Vec<u8>,
            strength: Vec<u8>,
            ndc_code: Vec<u8>,
            storage_temp_min: i16,
            storage_temp_max: i16,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Verify caller is a manufacturer
            let manufacturer_org_id = pallet_permissions::Pallet::<T>::ensure_org_type(
                &who,
                OrganizationType::Manufacturer,
            )?;

            // Validate temperature range
            ensure!(
                storage_temp_min < storage_temp_max,
                Error::<T>::InvalidTemperatureRange
            );

            // Convert to bounded vecs
            let bounded_generic_name = BoundedVec::<u8, ConstU32<128>>::try_from(generic_name)
                .map_err(|_| Error::<T>::ValueTooLong)?;
            let bounded_brand_name = BoundedVec::<u8, ConstU32<128>>::try_from(brand_name)
                .map_err(|_| Error::<T>::ValueTooLong)?;
            let bounded_dosage_form = BoundedVec::<u8, ConstU32<64>>::try_from(dosage_form)
                .map_err(|_| Error::<T>::ValueTooLong)?;
            let bounded_strength = BoundedVec::<u8, ConstU32<32>>::try_from(strength)
                .map_err(|_| Error::<T>::ValueTooLong)?;
            let bounded_ndc_code = BoundedVec::<u8, ConstU32<32>>::try_from(ndc_code)
                .map_err(|_| Error::<T>::ValueTooLong)?;

            // Get next product ID
            let product_id = NextProductId::<T>::get();
            let current_block = frame_system::Pallet::<T>::block_number();

            // Create product
            let product = DrugProduct {
                product_id,
                manufacturer_org_id,
                generic_name: bounded_generic_name,
                brand_name: bounded_brand_name,
                dosage_form: bounded_dosage_form,
                strength: bounded_strength,
                ndc_code: bounded_ndc_code,
                storage_temp_min,
                storage_temp_max,
                created_at: current_block,
            };

            // Store product
            Products::<T>::insert(product_id, product);

            // Add to manufacturer's product list
            ProductsByManufacturer::<T>::try_mutate(manufacturer_org_id, |products| {
                products.try_push(product_id)
                    .map_err(|_| Error::<T>::TooManyProducts)
            })?;

            // Increment counter
            NextProductId::<T>::put(product_id + 1);

            // Emit event
            Self::deposit_event(Event::ProductRegistered {
                product_id,
                manufacturer_org_id,
            });

            Ok(())
        }

        /// Create a new batch of a product
        /// 
        /// Only the product's manufacturer can create batches
        #[pallet::call_index(1)]
        #[pallet::weight(10_000)]
        pub fn create_batch(
            origin: OriginFor<T>,
            product_id: u64,
            manufacturing_date: u64,
            expiration_date: u64,
            quantity: u32,
            manufacturing_facility: Vec<u8>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Get manufacturer org ID
            let manufacturer_org_id = pallet_permissions::Pallet::<T>::ensure_org_type(
                &who,
                OrganizationType::Manufacturer,
            )?;

            // Get product
            let product = Products::<T>::get(product_id)
                .ok_or(Error::<T>::ProductNotFound)?;

            // Verify caller is the product's manufacturer
            ensure!(
                product.manufacturer_org_id == manufacturer_org_id,
                Error::<T>::NotAManufacturer
            );

            // Validate dates
            ensure!(
                expiration_date > manufacturing_date,
                Error::<T>::InvalidExpirationDate
            );

            // Validate quantity
            ensure!(quantity > 0, Error::<T>::InvalidQuantity);

            // Convert facility to bounded vec
            let bounded_facility = BoundedVec::<u8, ConstU32<128>>::try_from(manufacturing_facility)
                .map_err(|_| Error::<T>::ValueTooLong)?;

            // Get next batch ID
            let batch_id = NextBatchId::<T>::get();
            let current_block = frame_system::Pallet::<T>::block_number();

            // Create batch
            let batch = Batch {
                batch_id,
                product_id,
                manufacturing_date,
                expiration_date,
                quantity,
                dispensed_quantity: 0,
                manufacturing_facility: bounded_facility,
                current_custodian_org_id: manufacturer_org_id,
                status: BatchStatus::Active,
                created_at: current_block,
            };

            // Store batch
            Batches::<T>::insert(batch_id, batch);

            // Add to product's batch list
            BatchesByProduct::<T>::try_mutate(product_id, |batches| {
                batches.try_push(batch_id)
                    .map_err(|_| Error::<T>::TooManyBatches)
            })?;

            // Add to manufacturer's inventory
            BatchesByCustodian::<T>::try_mutate(manufacturer_org_id, |batches| {
                batches.try_push(batch_id)
                    .map_err(|_| Error::<T>::TooManyBatches)
            })?;

            // Increment counter
            NextBatchId::<T>::put(batch_id + 1);

            // Emit event
            Self::deposit_event(Event::BatchCreated {
                batch_id,
                product_id,
                manufacturer_org_id,
                quantity,
            });

            Ok(())
        }

        /// Update batch status
        ///
        /// Subject to the state machine transition matrix. Custodians may set
        /// `Quarantined` or `Recalled` from operable states. Only a regulator
        /// may release `Quarantined → Active`. `InTransit` transitions are
        /// exclusively managed by `pallet-custody-transfer` and are blocked here.
        #[pallet::call_index(2)]
        #[pallet::weight(10_000)]
        pub fn update_batch_status(
            origin: OriginFor<T>,
            batch_id: u64,
            new_status: BatchStatus,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            let caller_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            let is_custodian = batch.current_custodian_org_id == caller_org_id;
            let is_regulator = pallet_permissions::Pallet::<T>::is_regulator(&who);

            ensure!(is_custodian || is_regulator, Error::<T>::NotCustodian);

            // Validate the transition is permitted at all
            ensure!(
                Self::is_valid_transition(&batch.status, &new_status),
                Error::<T>::InvalidStatusTransition
            );

            // Some transitions require regulator authority even when the state
            // machine permits them (e.g. releasing a quarantined batch)
            ensure!(
                Self::caller_may_make_transition(&batch.status, &new_status, is_regulator),
                Error::<T>::NotAuthorizedForTransition
            );

            let old_status = batch.status.clone();
            batch.status = new_status.clone();
            Batches::<T>::insert(batch_id, batch);

            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status,
                new_status,
                triggered_by: TriggerSource::DirectCall { org_id: caller_org_id },
            });

            Ok(())
        }

        /// Flag a batch for regulatory inspection, placing it under quarantine.
        ///
        /// Only regulators may call this. Unlike `update_batch_status`, this
        /// extrinsic requires a mandatory `reason` that is recorded on-chain
        /// and emitted in the event — giving the quarantine legal standing.
        ///
        /// Valid from any non-terminal, non-quarantined status (Active or InTransit).
        /// A batch already Recalled, Expired, or Dispensed cannot be quarantined.
        #[pallet::call_index(3)]
        #[pallet::weight(10_000)]
        pub fn flag_batch_for_inspection(
            origin: OriginFor<T>,
            batch_id: u64,
            reason: Vec<u8>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Only regulators may flag batches
            ensure!(
                pallet_permissions::Pallet::<T>::is_regulator(&who),
                Error::<T>::NotARegulator
            );

            let regulator_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            // Quarantine is valid from Active or InTransit.
            // Terminal states and Quarantined itself are rejected.
            ensure!(
                matches!(batch.status, BatchStatus::Active | BatchStatus::InTransit),
                Error::<T>::InvalidStatusTransition
            );

            let bounded_reason = BoundedVec::<u8, ConstU32<256>>::try_from(reason)
                .map_err(|_| Error::<T>::ReasonTooLong)?;

            let old_status = batch.status.clone();
            batch.status = BatchStatus::Quarantined;
            Batches::<T>::insert(batch_id, &batch);

            // Emit the generic status update for consistency with other status
            // changes — indexers listening to BatchStatusUpdated will catch this.
            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status,
                new_status: BatchStatus::Quarantined,
                triggered_by: TriggerSource::DirectCall { org_id: regulator_org_id },
            });

            // Emit the regulator-specific event carrying the reason.
            // This is the event of record for compliance audit trails.
            Self::deposit_event(Event::BatchFlaggedForInspection {
                batch_id,
                flagged_by: who,
                regulator_org_id,
                reason: bounded_reason,
            });

            Ok(())
        }

        /// Release a quarantined batch back to Active circulation.
        ///
        /// Only regulators may call this. Mandatory `notes` must document
        /// what investigation was performed and why the batch is cleared.
        /// This is the only valid path from Quarantined → Active.
        #[pallet::call_index(4)]
        #[pallet::weight(10_000)]
        pub fn release_quarantine(
            origin: OriginFor<T>,
            batch_id: u64,
            notes: Vec<u8>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            ensure!(
                pallet_permissions::Pallet::<T>::is_regulator(&who),
                Error::<T>::NotARegulator
            );

            let regulator_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            // Must be Quarantined — any other status is a caller error
            ensure!(
                batch.status == BatchStatus::Quarantined,
                Error::<T>::BatchNotQuarantined
            );

            let bounded_notes = BoundedVec::<u8, ConstU32<256>>::try_from(notes)
                .map_err(|_| Error::<T>::ReasonTooLong)?;

            batch.status = BatchStatus::Active;
            Batches::<T>::insert(batch_id, &batch);

            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status: BatchStatus::Quarantined,
                new_status: BatchStatus::Active,
                triggered_by: TriggerSource::DirectCall { org_id: regulator_org_id },
            });

            Self::deposit_event(Event::QuarantineReleased {
                batch_id,
                released_by: who,
                regulator_org_id,
                notes: bounded_notes,
            });

            Ok(())
        }

        /// Settle a dispensing period for a batch.
        ///
        /// Called by a pharmacy to report units dispensed since the last
        /// settlement. This is a periodic settlement call, not a per-sale
        /// call — the pharmacy's internal system tracks individual sales;
        /// the chain enforces that cumulative reported totals never exceed
        /// the batch quantity.
        ///
        /// Automatically marks the batch as `Dispensed` when the cumulative
        /// total reaches the full batch quantity.
        #[pallet::call_index(5)]
        #[pallet::weight(Weight::from_parts(10_000, 0) + T::DbWeight::get().reads_writes(1, 1))]
        pub fn dispense_units(
            origin: OriginFor<T>,
            batch_id: u64,
            quantity: u32,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Must be a pharmacy
            ensure!(
                pallet_permissions::Pallet::<T>::is_org_type(&who, OrganizationType::Pharmacy),
                Error::<T>::NotAPharmacy
            );

            // Must be the current custodian — also gives us the org_id
            let pharmacy_org_id = Self::ensure_is_custodian(&who, batch_id)?;

            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            ensure!(
                T::UnixTime::now().as_secs() < batch.expiration_date,
                Error::<T>::BatchExpired
            );

            // Only Active batches can be dispensed — not InTransit, Quarantined, etc.
            ensure!(
                batch.status == BatchStatus::Active,
                Error::<T>::InvalidBatchStatus
            );

            // Settlement must not push cumulative total past the batch quantity
            let new_dispensed = batch.dispensed_quantity
                .checked_add(quantity)
                .ok_or(Error::<T>::QuantityExceedsAvailable)?;

            ensure!(
                new_dispensed <= batch.quantity,
                Error::<T>::QuantityExceedsAvailable
            );

            batch.dispensed_quantity = new_dispensed;
            let remaining = batch.quantity - new_dispensed;

            // If fully dispensed, close the batch automatically
            if remaining == 0 {
                let old_status = batch.status.clone();
                batch.status = BatchStatus::Dispensed;
                Batches::<T>::insert(batch_id, &batch);

                Self::deposit_event(Event::BatchStatusUpdated {
                    batch_id,
                    old_status,
                    new_status: BatchStatus::Dispensed,
                    triggered_by: TriggerSource::DirectCall { org_id: pharmacy_org_id },
                });
            } else {
                Batches::<T>::insert(batch_id, &batch);
            }

            Self::deposit_event(Event::UnitsDispensed {
                batch_id,
                dispensed_by: who,
                pharmacy_org_id,
                quantity,
                dispensed_quantity: new_dispensed,
                remaining,
            });

            Ok(())
        }
    }

    impl<T: Config> Pallet<T> {
        /// Returns true if the `from → to` transition is structurally permitted
        /// by the state machine, regardless of who is calling.
        ///
        /// Rules:
        /// - Terminal states (Recalled, Expired, Dispensed) have no outgoing edges.
        /// - InTransit transitions are owned by pallet-custody-transfer; this
        ///   extrinsic must never produce or consume InTransit.
        /// - A batch that is already in a state cannot transition to itself.
        pub fn is_valid_transition(from: &BatchStatus, to: &BatchStatus) -> bool {
            // No self-transitions
            if from == to { return false; }

            match from {
                // Active batches can be flagged or recalled directly.
                // The InTransit path is blocked here; custody-transfer owns it.
                BatchStatus::Active => matches!(
                    to,
                    BatchStatus::Quarantined | BatchStatus::Recalled | BatchStatus::Expired
                ),

                // InTransit batches: only quarantine or recall are allowed via this
                // extrinsic (e.g. regulator acts while goods are moving).
                // Active and InTransit transitions are custody-transfer's domain.
                BatchStatus::InTransit => matches!(
                    to,
                    BatchStatus::Quarantined | BatchStatus::Recalled
                ),

                // Quarantined: can be recalled (terminal) or released back to Active
                // (regulator only — enforced in caller_may_make_transition).
                BatchStatus::Quarantined => matches!(
                    to,
                    BatchStatus::Active | BatchStatus::Recalled
                ),

                // Terminal states — no transitions allowed.
                BatchStatus::Recalled  => false,
                BatchStatus::Expired   => false,
                BatchStatus::Dispensed => false,
            }
        }

        /// Returns true if the caller has sufficient authority for the given
        /// transition. Call this only after `is_valid_transition` passes.
        ///
        /// Rules:
        /// - Quarantined → Active requires regulator authority.
        /// - All other permitted transitions can be made by the custodian.
        /// - Regulators may make any structurally valid transition.
        pub fn caller_may_make_transition(
            from: &BatchStatus,
            to: &BatchStatus,
            is_regulator: bool,
        ) -> bool {
            match (from, to) {
                // Releasing a quarantine is a regulated action — only a regulator
                // may determine that a batch is safe to return to circulation.
                (BatchStatus::Quarantined, BatchStatus::Active) => is_regulator,

                // All other valid transitions can be made by the custodian.
                // Regulators can make them too (is_regulator || is_custodian is
                // checked before this function is called).
                _ => true,
            }
        }

        /// Check if a product exists
        pub fn product_exists(product_id: u64) -> bool {
            Products::<T>::contains_key(product_id)
        }

        /// Check if a batch exists
        pub fn batch_exists(batch_id: u64) -> bool {
            Batches::<T>::contains_key(batch_id)
        }

        /// Get product by ID
        pub fn get_product(product_id: u64) -> Option<DrugProduct<T>> {
            Products::<T>::get(product_id)
        }

        /// Get batch by ID
        pub fn get_batch(batch_id: u64) -> Option<Batch<T>> {
            Batches::<T>::get(batch_id)
        }

        /// Check if batch is active
        pub fn is_batch_active(batch_id: u64) -> bool {
            if let Some(batch) = Self::get_batch(batch_id) {
                batch.status == BatchStatus::Active
            } else {
                false
            }
        }

        /// Get current custodian of batch
        pub fn get_batch_custodian(batch_id: u64) -> Option<u64> {
            Self::get_batch(batch_id).map(|b| b.current_custodian_org_id)
        }

        /// Get all batches for a product
        pub fn get_batches_for_product(product_id: u64) -> Vec<u64> {
            BatchesByProduct::<T>::get(product_id).into_inner()
        }

        /// Get all batches held by an organization
        pub fn get_batches_for_custodian(org_id: u64) -> Vec<u64> {
            BatchesByCustodian::<T>::get(org_id).into_inner()
        }

        /// Get all products by a manufacturer
        pub fn get_products_by_manufacturer(org_id: u64) -> Vec<u64> {
            ProductsByManufacturer::<T>::get(org_id).into_inner()
        }

        /// Verify caller is current custodian
        pub fn ensure_is_custodian(
            account: &T::AccountId,
            batch_id: u64,
        ) -> Result<u64, DispatchError> {
            let batch = Self::get_batch(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            let caller_org_id = pallet_permissions::Pallet::<T>::get_org_id(account)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            ensure!(
                batch.current_custodian_org_id == caller_org_id,
                Error::<T>::NotCustodian
            );

            Ok(caller_org_id)
        }

        /// Called by pallet-custody-transfer when a transfer is initiated.
        /// Marks the batch as InTransit. Only valid from Active status.
        pub fn mark_in_transit(batch_id: u64, transfer_id: u64) -> DispatchResult {
            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            ensure!(
                T::UnixTime::now().as_secs() < batch.expiration_date,
                Error::<T>::BatchExpired
            );

            ensure!(
                batch.status == BatchStatus::Active,
                Error::<T>::InvalidBatchStatus
            );

            let old_status = batch.status.clone();
            batch.status = BatchStatus::InTransit;
            Batches::<T>::insert(batch_id, &batch);

            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status,
                new_status: BatchStatus::InTransit,
                triggered_by: TriggerSource::TransferInitiated { transfer_id },
            });

            Ok(())
        }

        /// Called by pallet-custody-transfer when a transfer is accepted.
        /// Moves the batch to the new custodian and resets status to Active.
        pub fn complete_transfer(
            batch_id: u64,
            new_custodian_org_id: u64,
            transfer_id: u64,
        ) -> DispatchResult {
            // Verify new custodian exists and is active
            ensure!(
                pallet_permissions::Pallet::<T>::organizations(new_custodian_org_id)
                    .map(|o| o.status == pallet_permissions::OrganizationStatus::Active)
                    .unwrap_or(false),
                Error::<T>::OrganizationNotFound
            );

            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            ensure!(
                batch.status == BatchStatus::InTransit,
                Error::<T>::InvalidBatchStatus
            );

            let old_custodian = batch.current_custodian_org_id;

            // Update inventory indexes
            BatchesByCustodian::<T>::mutate(old_custodian, |batches| {
                if let Some(pos) = batches.iter().position(|&id| id == batch_id) {
                    batches.swap_remove(pos);
                }
            });
            BatchesByCustodian::<T>::try_mutate(new_custodian_org_id, |batches| {
                batches.try_push(batch_id).map_err(|_| Error::<T>::TooManyBatches)
            })?;

            batch.current_custodian_org_id = new_custodian_org_id;
            batch.status = BatchStatus::Active;
            Batches::<T>::insert(batch_id, &batch);

            Self::deposit_event(Event::BatchCustodianUpdated {
                batch_id,
                old_custodian,
                new_custodian: new_custodian_org_id,
                triggered_by: TriggerSource::TransferCompleted { transfer_id },
            });
            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status: BatchStatus::InTransit,
                new_status: BatchStatus::Active,
                triggered_by: TriggerSource::TransferCompleted { transfer_id },
            });

            Ok(())
        }

        /// Called by pallet-custody-transfer when a transfer is rejected.
        /// Restores the batch to its previous status (before it was marked InTransit).
        pub fn restore_after_rejection(
            batch_id: u64,
            prev_status: BatchStatus,
            transfer_id: u64,
        ) -> DispatchResult {
            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            ensure!(
                batch.status == BatchStatus::InTransit,
                Error::<T>::InvalidBatchStatus
            );

            // Only Active is a valid previous status to restore to —
            // you cannot have initiated a transfer from Recalled/Quarantined/Expired/Dispensed
            ensure!(
                prev_status == BatchStatus::Active,
                Error::<T>::InvalidBatchStatus
            );

            batch.status = prev_status.clone();
            Batches::<T>::insert(batch_id, &batch);

            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status: BatchStatus::InTransit,
                new_status: prev_status,
                triggered_by: TriggerSource::TransferRejected { transfer_id },
            });

            Ok(())
        }

        /// Called by pallet-recall to mark a single batch as Recalled.
        ///
        /// Idempotent: if the batch is already Recalled this is a no-op and
        /// returns Ok(()). This is intentional — initiate_product_recall reads
        /// all batch IDs for a product and calls this for each; we must not
        /// roll back the entire extrinsic because one batch was already recalled.
        ///
        /// All other terminal states (Expired, Dispensed) are also treated as
        /// no-ops — a batch that has already left the supply chain is not a
        /// recall concern.
        pub fn internal_set_recalled(batch_id: u64, recall_id: u64) -> DispatchResult {
            let mut batch = match Batches::<T>::get(batch_id) {
                Some(b) => b,
                None => return Err(Error::<T>::BatchNotFound.into()),
            };

            // Already in a terminal state — nothing to do
            match batch.status {
                BatchStatus::Recalled | BatchStatus::Expired | BatchStatus::Dispensed => {
                    return Ok(());
                }
                _ => {}
            }

            let old_status = batch.status.clone();
            batch.status = BatchStatus::Recalled;
            Batches::<T>::insert(batch_id, &batch);

            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status,
                new_status: BatchStatus::Recalled,
                triggered_by: TriggerSource::DirectCall { org_id: recall_id },
            });

            Ok(())
        }
    }
}