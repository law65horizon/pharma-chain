
#![cfg_attr(not(feature = "std"), no_std)]

pub use pallet::*;

extern crate alloc;

#[cfg(test)]
mod mock;

#[cfg(test)]
mod tests;


#[frame_support::pallet]
pub mod pallet {
    use frame_support::pallet_prelude::*;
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
        pub manufacturing_date: BlockNumberFor<T>,
        pub expiration_date: BlockNumberFor<T>,
        pub quantity: u32,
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
        /// Batch status updated [batch_id, old_status, new_status]
        BatchStatusUpdated {
            batch_id: u64,
            old_status: BatchStatus,
            new_status: BatchStatus,
        },
        /// Batch custodian updated [batch_id, old_custodian, new_custodian]
        BatchCustodianUpdated {
            batch_id: u64,
            old_custodian: u64,
            new_custodian: u64,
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
        /// Not the current custodian
        NotCustodian,
        /// Organization not found or not active
        OrganizationNotFound,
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
            manufacturing_date: BlockNumberFor<T>,
            expiration_date: BlockNumberFor<T>,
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
        /// Can be called by current custodian or regulator
        #[pallet::call_index(2)]
        #[pallet::weight(10_000)]
        pub fn update_batch_status(
            origin: OriginFor<T>,
            batch_id: u64,
            new_status: BatchStatus,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            // Get caller's org ID
            let caller_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            // Get batch
            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            // Check if caller is custodian or regulator
            let is_custodian = batch.current_custodian_org_id == caller_org_id;
            let is_regulator = pallet_permissions::Pallet::<T>::is_regulator(&who);

            ensure!(
                is_custodian || is_regulator,
                Error::<T>::NotCustodian
            );

            let old_status = batch.status.clone();

            // Update status
            batch.status = new_status.clone();
            Batches::<T>::insert(batch_id, batch);

            // Emit event
            Self::deposit_event(Event::BatchStatusUpdated {
                batch_id,
                old_status,
                new_status,
            });

            Ok(())
        }

        /// Update batch custodian (internal use by custody-transfer pallet)
        /// 
        /// This will be called by pallet-custody-transfer
        /// For now, allow root only for testing
        #[pallet::call_index(3)]
        #[pallet::weight(10_000)]
        pub fn update_batch_custodian(
            origin: OriginFor<T>,
            batch_id: u64,
            new_custodian_org_id: u64,
        ) -> DispatchResult {
            // For now, only root can call this
            // Later, this will be callable by pallet-custody-transfer
            ensure_root(origin)?;

            // Verify new custodian exists
            ensure!(
                pallet_permissions::Pallet::<T>::organizations(new_custodian_org_id).is_some(),
                Error::<T>::OrganizationNotFound
            );

            // Get batch
            let mut batch = Batches::<T>::get(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            let old_custodian = batch.current_custodian_org_id;

            // Remove from old custodian's inventory
            BatchesByCustodian::<T>::mutate(old_custodian, |batches| {
                if let Some(pos) = batches.iter().position(|&id| id == batch_id) {
                    batches.swap_remove(pos);
                }
            });

            // Add to new custodian's inventory
            BatchesByCustodian::<T>::try_mutate(new_custodian_org_id, |batches| {
                batches.try_push(batch_id)
                    .map_err(|_| Error::<T>::TooManyBatches)
            })?;

            // Update batch
            batch.current_custodian_org_id = new_custodian_org_id;
            Batches::<T>::insert(batch_id, batch);

            // Emit event
            Self::deposit_event(Event::BatchCustodianUpdated {
                batch_id,
                old_custodian,
                new_custodian: new_custodian_org_id,
            });

            Ok(())
        }
    }

    impl<T: Config> Pallet<T> {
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

        /// Internal function to update batch status
        /// Can be called by other pallets without origin checks
        pub fn internal_update_batch_status(
            batch_id: u64,
            new_status: BatchStatus,
        ) -> DispatchResult {
            // Get batch
            let mut batch = Batches::<T>::get(batch_id)
                    .ok_or(Error::<T>::BatchNotFound)?;

            let old_status = batch.status.clone();

            // Update status
            batch.status = new_status.clone();
            Batches::<T>::insert(batch_id, batch);

            // Emit event
            Self::deposit_event(Event::BatchStatusUpdated {
                    batch_id,
                    old_status,
                    new_status,
            });

            Ok(())
        }
    }
}