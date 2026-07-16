// pallets/permissions/src/lib.rs
#![cfg_attr(not(feature = "std"), no_std)]

pub use pallet::*;

extern crate alloc;

use alloc::{
	format,
	string::{String, ToString},
	vec::Vec,
};

#[cfg(test)]
mod mock;

#[cfg(test)]
mod tests;

#[frame_support::pallet]
pub mod pallet {
    use frame_support::pallet_prelude::*;
    use frame_support::traits::EnsureOrigin;
    use frame_system::pallet_prelude::*;
    use alloc::vec::Vec;

    /// Organization types in the pharmaceutical supply chain
    #[derive(
    Clone, Encode, Decode, Eq, PartialEq,
    RuntimeDebug, TypeInfo, MaxEncodedLen,
    DecodeWithMemTracking,
    serde::Serialize, serde::Deserialize,
)]
#[serde(rename_all = "camelCase")]  // optional, but conventional
pub enum OrganizationType {
    Manufacturer,
    Distributor,
    Pharmacy,
    Regulator,
}

    /// Organization status
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    pub enum OrganizationStatus {
        Active,
        Suspended,
    }

    /// Organization information
    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking)]
    #[scale_info(skip_type_params(T))]
    pub struct Organization<T: Config> {
        pub org_id: u64,
        pub name: BoundedVec<u8, ConstU32<128>>,
        pub org_type: OrganizationType,
        pub account_id: T::AccountId,
        pub status: OrganizationStatus,
        pub created_at: BlockNumberFor<T>,
    }

    #[pallet::pallet]
    pub struct Pallet<T>(_);

    #[pallet::config]
    pub trait Config: frame_system::Config {
        /// The overarching event type
        type RuntimeEvent: From<Event<Self>> + IsType<<Self as frame_system::Config>::RuntimeEvent>;

        /// Origin that can register, suspend, reactivate, and update organizations.
        /// Wired to `EnsureRoot<AccountId>` for MVP; swap for a governance origin later
        /// without touching any pallet code.
        type AdminOrigin: EnsureOrigin<Self::RuntimeOrigin>;

        /// Origin that represents a verified regulator.
        /// Reserved for future use in regulator-gated extrinsics; defined here so
        /// downstream pallets (pharma-product, recall) can refer to the same type
        /// via their own Config bounds.
        type RegulatorOrigin: EnsureOrigin<Self::RuntimeOrigin>;
    }

    // ===== STORAGE =====

    /// Counter for organization IDs
    #[pallet::storage]
    #[pallet::getter(fn next_organization_id)]
    pub type NextOrganizationId<T> = StorageValue<_, u64, ValueQuery>;

    /// Organizations by ID
    #[pallet::storage]
    #[pallet::getter(fn organizations)]
    pub type Organizations<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        u64,  // org_id
        Organization<T>,
        OptionQuery,
    >;

    /// Map account ID to organization ID
    #[pallet::storage]
    #[pallet::getter(fn account_to_org)]
    pub type AccountToOrg<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        T::AccountId,
        u64,  // org_id
        OptionQuery,
    >;

    /// Organizations by type (for easy filtering)
    #[pallet::storage]
    #[pallet::getter(fn orgs_by_type)]
    pub type OrganizationsByType<T: Config> = StorageMap<
        _,
        Blake2_128Concat,
        OrganizationType,
        BoundedVec<u64, ConstU32<1000>>,  // list of org_ids
        ValueQuery,
    >;

    // ===== GENESIS CONFIG =====

    #[pallet::genesis_config]
    pub struct GenesisConfig<T: Config> {
        pub organizations: Vec<(T::AccountId, Vec<u8>, OrganizationType)>,
    }

    impl<T: Config> Default for GenesisConfig<T> {
        fn default() -> Self {
            Self { organizations: Vec::new() }
        }
    }

    #[pallet::genesis_build]
    impl<T: Config> BuildGenesisConfig for GenesisConfig<T> {
        fn build(&self) {
            for (account, name, org_type) in &self.organizations {
                let org_id = NextOrganizationId::<T>::get();

                let bounded_name = BoundedVec::<u8, ConstU32<128>>::try_from(name.clone())
                    .expect("Organization name too long");

                let org = Organization {
                    org_id,
                    name: bounded_name,
                    org_type: org_type.clone(),
                    account_id: account.clone(),
                    status: OrganizationStatus::Active,
                    created_at: 0u32.into(),
                };

                Organizations::<T>::insert(org_id, org);
                AccountToOrg::<T>::insert(account.clone(), org_id);

                OrganizationsByType::<T>::try_mutate(org_type, |orgs| {
                    orgs.try_push(org_id)
                }).expect("Too many organizations");

                NextOrganizationId::<T>::put(org_id + 1);
            }
        }
    }

    // ===== EVENTS =====

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        /// Organization registered [org_id, account_id, org_type]
        OrganizationRegistered {
            org_id: u64,
            account_id: T::AccountId,
            org_type: OrganizationType,
        },
        /// Organization status changed [org_id, new_status]
        OrganizationStatusChanged {
            org_id: u64,
            status: OrganizationStatus,
        },
        /// Organization account updated [org_id, old_account, new_account]
        OrganizationAccountUpdated {
            org_id: u64,
            old_account: T::AccountId,
            new_account: T::AccountId,
        },
    }

    // ===== ERRORS =====

    #[pallet::error]
    pub enum Error<T> {
        /// Organization not found
        OrganizationNotFound,
        /// Account already associated with an organization
        AccountAlreadyRegistered,
        /// Organization name too long
        NameTooLong,
        /// Not authorized to perform this action
        NotAuthorized,
        /// Organization is suspended
        OrganizationSuspended,
        /// Cannot perform action on self
        CannotActOnSelf,
        /// Too many organizations of this type
        TooManyOrganizations,
    }

    // ===== EXTRINSICS =====

    #[pallet::call]
    impl<T: Config> Pallet<T> {
        /// Register a new organization
        /// 
        /// Only sudo/admin can call this initially
        /// In production, this would be gated by governance
        #[pallet::call_index(0)]
        #[pallet::weight(10_000)]
        pub fn register_organization(
            origin: OriginFor<T>,
            account_id: T::AccountId,
            name: Vec<u8>,
            org_type: OrganizationType,
        ) -> DispatchResult {
            // AdminOrigin is wired to EnsureRoot<AccountId> in the runtime for MVP.
            // When governance is added, only the runtime config changes — not this line.
            T::AdminOrigin::ensure_origin(origin)?;

            // Validate account not already registered
            ensure!(
                !AccountToOrg::<T>::contains_key(&account_id),
                Error::<T>::AccountAlreadyRegistered
            );

            // Validate name length
            let bounded_name = BoundedVec::<u8, ConstU32<128>>::try_from(name)
                .map_err(|_| Error::<T>::NameTooLong)?;

            // Get next org ID
            let org_id = NextOrganizationId::<T>::get();
            let current_block = frame_system::Pallet::<T>::block_number();

            // Create organization
            let org = Organization {
                org_id,
                name: bounded_name,
                org_type: org_type.clone(),
                account_id: account_id.clone(),
                status: OrganizationStatus::Active,
                created_at: current_block,
            };

            // Store organization
            Organizations::<T>::insert(org_id, org);
            AccountToOrg::<T>::insert(&account_id, org_id);
            
            // Add to type index
            OrganizationsByType::<T>::try_mutate(&org_type, |orgs| {
                orgs.try_push(org_id)
                    .map_err(|_| Error::<T>::TooManyOrganizations)
            })?;

            // Increment counter
            NextOrganizationId::<T>::put(org_id + 1);

            // Emit event
            Self::deposit_event(Event::OrganizationRegistered {
                org_id,
                account_id,
                org_type,
            });

            Ok(())
        }

        /// Suspend an organization
        #[pallet::call_index(1)]
        #[pallet::weight(10_000)]
        pub fn suspend_organization(
            origin: OriginFor<T>,
            org_id: u64,
        ) -> DispatchResult {
            // Only AdminOrigin can suspend (root for MVP, governance later)
            T::AdminOrigin::ensure_origin(origin)?;

            // Get organization
            let mut org = Organizations::<T>::get(org_id)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            // Update status
            org.status = OrganizationStatus::Suspended;
            Organizations::<T>::insert(org_id, org);

            // Emit event
            Self::deposit_event(Event::OrganizationStatusChanged {
                org_id,
                status: OrganizationStatus::Suspended,
            });

            Ok(())
        }

        /// Reactivate a suspended organization
        #[pallet::call_index(2)]
        #[pallet::weight(10_000)]
        pub fn reactivate_organization(
            origin: OriginFor<T>,
            org_id: u64,
        ) -> DispatchResult {
            // Only AdminOrigin can reactivate
            T::AdminOrigin::ensure_origin(origin)?;

            // Get organization
            let mut org = Organizations::<T>::get(org_id)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            // Update status
            org.status = OrganizationStatus::Active;
            Organizations::<T>::insert(org_id, org);

            // Emit event
            Self::deposit_event(Event::OrganizationStatusChanged {
                org_id,
                status: OrganizationStatus::Active,
            });

            Ok(())
        }

        /// Update organization's account ID
        #[pallet::call_index(3)]
        #[pallet::weight(10_000)]
        pub fn update_organization_account(
            origin: OriginFor<T>,
            org_id: u64,
            new_account: T::AccountId,
        ) -> DispatchResult {
            // Only AdminOrigin can update accounts
            T::AdminOrigin::ensure_origin(origin)?;

            // Ensure new account not already registered
            ensure!(
                !AccountToOrg::<T>::contains_key(&new_account),
                Error::<T>::AccountAlreadyRegistered
            );

            // Get organization
            let mut org = Organizations::<T>::get(org_id)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let old_account = org.account_id.clone();

            // Update mappings
            AccountToOrg::<T>::remove(&old_account);
            AccountToOrg::<T>::insert(&new_account, org_id);

            // Update organization
            org.account_id = new_account.clone();
            Organizations::<T>::insert(org_id, org);

            // Emit event
            Self::deposit_event(Event::OrganizationAccountUpdated {
                org_id,
                old_account,
                new_account,
            });

            Ok(())
        }
    }

    // ===== HELPER FUNCTIONS =====

    impl<T: Config> Pallet<T> {
        /// Check if account belongs to an organization
        pub fn is_registered(account: &T::AccountId) -> bool {
            AccountToOrg::<T>::contains_key(account)
        }

        /// Get organization ID for an account
        pub fn get_org_id(account: &T::AccountId) -> Option<u64> {
            AccountToOrg::<T>::get(account)
        }

        /// Get organization by account
        pub fn get_org_by_account(account: &T::AccountId) -> Option<Organization<T>> {
            let org_id = Self::get_org_id(account)?;
            Organizations::<T>::get(org_id)
        }

        /// Check if account is of specific organization type
        pub fn is_org_type(account: &T::AccountId, org_type: OrganizationType) -> bool {
            if let Some(org) = Self::get_org_by_account(account) {
                org.org_type == org_type && org.status == OrganizationStatus::Active
            } else {
                false
            }
        }

        /// Check if account is a manufacturer
        pub fn is_manufacturer(account: &T::AccountId) -> bool {
            Self::is_org_type(account, OrganizationType::Manufacturer)
        }

        /// Check if account is a distributor
        pub fn is_distributor(account: &T::AccountId) -> bool {
            Self::is_org_type(account, OrganizationType::Distributor)
        }

        /// Check if account is a pharmacy
        pub fn is_pharmacy(account: &T::AccountId) -> bool {
            Self::is_org_type(account, OrganizationType::Pharmacy)
        }

        /// Check if account is a regulator
        pub fn is_regulator(account: &T::AccountId) -> bool {
            Self::is_org_type(account, OrganizationType::Regulator)
        }

        /// Check if organization is active
        pub fn is_active(account: &T::AccountId) -> bool {
            if let Some(org) = Self::get_org_by_account(account) {
                org.status == OrganizationStatus::Active
            } else {
                false
            }
        }

        /// Ensure account is of specific type and active
        pub fn ensure_org_type(
            account: &T::AccountId,
            org_type: OrganizationType,
        ) -> Result<u64, DispatchError> {
            let org = Self::get_org_by_account(account)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            ensure!(
                org.status == OrganizationStatus::Active,
                Error::<T>::OrganizationSuspended
            );

            ensure!(
                org.org_type == org_type,
                Error::<T>::NotAuthorized
            );

            Ok(org.org_id)
        }

        /// Get all organizations of a specific type
        pub fn get_orgs_by_type(org_type: OrganizationType) -> Vec<u64> {
            OrganizationsByType::<T>::get(org_type).into_inner()
        }
    }
}