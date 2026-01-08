#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

pub use pallet::*;

#[frame_support::pallet]
pub mod pallet {
    use super::*;
    use frame_support::{
        pallet_prelude::*,
        traits::{ConstU32, UnixTime},
        BoundedVec,
    };
    use frame_system::pallet_prelude::*;
    use pallet_permissions::{self};
    use pallet_pharma_product::{self, BatchStatus};
    use alloc::vec::Vec;
    use sp_core::{H256, ed25519::{Public, Signature}};
    use sp_runtime::traits::Hash;

    type DeviceId = BoundedVec<u8, ConstU32<32>>;

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen)]
    pub enum ComplianceFlag {
        Ok,
        TempBreach,
        HumidityBreach,
        ShockDetected,
        DeviceOffline,
        ManualReviewRequired,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen)]
    #[scale_info(skip_type_params(T))]
    pub struct DeviceInfo<T: Config> {
        pub owner_org: u64,
        pub registered_by: T::AccountId,
        pub public_key: Public, // For future device-signed data if needed
        pub active: bool,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen)]
    pub struct GatewayInfo {
        pub owner_org: u64,
        pub active: bool,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen)]
    #[scale_info(skip_type_params(T))]
    pub struct MonitoringAnchor<T: Config> {
        pub id: u64,
        pub product_id: u64,
        pub batch_id: u64,
        pub device_id: DeviceId,
        pub gateway: T::AccountId,
        pub from_ts: u64,
        pub to_ts: u64,
        pub merkle_root: H256,
        pub storage_uri: BoundedVec<u8, ConstU32<256>>,
        pub compliance_flag: ComplianceFlag,
    }

    #[pallet::pallet]
    pub struct Pallet<T>(_);

    #[pallet::config]
    pub trait Config: frame_system::Config 
        + pallet_permissions::Config 
        + pallet_pharma_product::Config
    {
        type RuntimeEvent: From<Event<Self>> + IsType<<Self as frame_system::Config>::RuntimeEvent>;
        /// For timestamp checks
        type UnixTime: UnixTime;
    }

    // STORAGE

    #[pallet::storage]
    #[pallet::getter(fn devices)]
    pub type Devices<T: Config> = StorageMap<_, Blake2_128Concat, DeviceId, DeviceInfo<T>, OptionQuery>;

    #[pallet::storage]
    #[pallet::getter(fn gateways)]
    pub type Gateways<T: Config> = StorageMap<_, Blake2_128Concat, T::AccountId, GatewayInfo, OptionQuery>;

    #[pallet::storage]
    #[pallet::getter(fn anchors)]
    pub type Anchors<T: Config> = StorageMap<_, Blake2_128Concat, u64, MonitoringAnchor<T>, OptionQuery>;

    #[pallet::storage]
    #[pallet::getter(fn anchors_by_batch)]
    pub type AnchorsByBatch<T: Config> = StorageMap<_, Blake2_128Concat, u64, BoundedVec<u64, ConstU32<10_000>>, ValueQuery>;

    #[pallet::storage]
    #[pallet::getter(fn last_anchor_to_ts)]
    pub type LastAnchorToTs<T: Config> = StorageDoubleMap<
        _, Blake2_128Concat, u64, // batch_id
        Blake2_128Concat, DeviceId,
        u64, // last to_ts
        OptionQuery,
    >;

    #[pallet::storage]
    #[pallet::getter(fn next_anchor_id)]
    pub type NextAnchorId<T> = StorageValue<_, u64, ValueQuery, ConstU64<1>>; // Start from 1

    // EVENTS

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        AnchorSubmitted { anchor_id: u64, batch_id: u64, gateway: T::AccountId, compliance_flag: ComplianceFlag },
        DeviceRegistered { device_id: DeviceId, owner_org: u64 },
        DeviceStatusChanged { device_id: DeviceId, active: bool },
        GatewayRegistered { owner_org: u64 },
        GatewayStatusChanged { gateway: T::AccountId, active: bool },
    }

    // ERRORS

    #[pallet::error]
    pub enum Error<T> {
        BatchNotFound,
        BatchNotActiveOrWrongCustodian,
        NotAuthorized,
        DeviceAlreadyRegistered,
        DeviceNotFound,
        InactiveDevice,
        GatewayAlreadyRegistered,
        GatewayNotFound,
        InactiveGateway,
        InvalidSignature,
        InvalidTimestampRange,
        OverlappingOrOutOfOrderTimestamp,
        TooManyAnchors,
        ValueTooLong,
        OrganizationNotFound,
    }

    // EXTRINSICS

    #[pallet::call]
    impl<T: Config> Pallet<T> {

        #[pallet::call_index(0)]
        #[pallet::weight(10_000)]
        pub fn register_device(
            origin: OriginFor<T>,
            device_id: DeviceId,
            public_key: Public,
            device_signature: Signature,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            ensure!(!Devices::<T>::contains_key(&device_id), Error::<T>::DeviceAlreadyRegistered);

            let org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let payload = Self::device_registration_payload(&device_id, &public_key, &who);

            ensure!(
                device_signature.verify(&payload[..], &public_key),
                Error::<T>::InvalidSignature
            );

            Devices::<T>::insert(&device_id, DeviceInfo {
                owner_org: org_id,
                registered_by: who,
                public_key,
                active: true,
            });

            Self::deposit_event(Event::DeviceRegistered { device_id, owner_org: org_id });
            Ok(())
        }

        #[pallet::call_index(1)]
        #[pallet::weight(10_000)]
        pub fn register_gateway(origin: OriginFor<T>) -> DispatchResult {
            let who = ensure_signed(origin)?;
            let org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            ensure!(!Gateways::<T>::contains_key(&who), Error::<T>::GatewayAlreadyRegistered);

            Gateways::<T>::insert(&who, GatewayInfo { owner_org: org_id, active: true });

            Self::deposit_event(Event::GatewayRegistered { owner_org: org_id });
            Ok(())
        }

        #[pallet::call_index(2)]
        #[pallet::weight(20_000)] // Higher weight for potential crypto ops
        pub fn submit_anchor(
            origin: OriginFor<T>,
            batch_id: u64,
            device_id: DeviceId,
            compliance_flag: ComplianceFlag,
            from_ts: u64,
            to_ts: u64,
            merkle_root: H256,
            storage_uri: Vec<u8>,
        ) -> DispatchResult {
            let gateway = ensure_signed(origin)?;

            let gateway_info = Gateways::<T>::get(&gateway).ok_or(Error::<T>::InactiveGateway)?;
            ensure!(gateway_info.active, Error::<T>::InactiveGateway);

            let device = Devices::<T>::get(&device_id).ok_or(Error::<T>::DeviceNotFound)?;
            ensure!(device.active, Error::<T>::InactiveDevice);
            ensure!(device.owner_org == gateway_info.owner_org, Error::<T>::NotAuthorized);

            let batch = pallet_pharma_product::Pallet::<T>::batches(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;
            ensure!(
                batch.status == BatchStatus::Active || batch.status == BatchStatus::InTransit,
                Error::<T>::BatchNotActiveOrWrongCustodian
            );
            ensure!(batch.current_custodian_org_id == gateway_info.owner_org, Error::<T>::BatchNotActiveOrWrongCustodian);

            ensure!(from_ts < to_ts, Error::<T>::InvalidTimestampRange);

            // Monotonic enforcement
            let last_to = LastAnchorToTs::<T>::get(batch_id, &device_id).unwrap_or(0);
            ensure!(from_ts >= last_to, Error::<T>::OverlappingOrOutOfOrderTimestamp);

            // Optional: prevent future timestamps too far ahead
            let now = T::UnixTime::now().as_secs();
            ensure!(to_ts <= now + 300, Error::<T>::InvalidTimestampRange); // Max 5 min ahead

            let bounded_uri = BoundedVec::<u8, ConstU32<256>>::try_from(storage_uri)
                .map_err(|_| Error::<T>::ValueTooLong)?;

            let anchor_id = NextAnchorId::<T>::get();
            NextAnchorId::<T>::put(anchor_id + 1);

            let anchor = MonitoringAnchor {
                id: anchor_id,
                product_id: batch.product_id,
                batch_id,
                device_id: device_id.clone(),
                gateway: gateway.clone(),
                from_ts,
                to_ts,
                merkle_root,
                storage_uri: bounded_uri,
                compliance_flag: compliance_flag.clone(),
            };

            Anchors::<T>::insert(anchor_id, &anchor);

            AnchorsByBatch::<T>::try_mutate(batch_id, |ids| {
                ids.try_push(anchor_id).map_err(|_| Error::<T>::TooManyAnchors)
            })?;

            LastAnchorToTs::<T>::insert(batch_id, &device_id, to_ts);

            Self::deposit_event(Event::AnchorSubmitted {
                anchor_id,
                batch_id,
                gateway,
                compliance_flag,
            });

            Ok(())
        }

        // Root-only admin functions
        #[pallet::call_index(3)]
        #[pallet::weight(10_000)]
        pub fn suspend_gateway(origin: OriginFor<T>, gateway: T::AccountId) -> DispatchResult {
            ensure_root(origin)?;
            Gateways::<T>::try_mutate(&gateway, |info| {
                let info = info.as_mut().ok_or(Error::<T>::GatewayNotFound)?;
                info.active = false;
                Ok(())
            })?;
            Self::deposit_event(Event::GatewayStatusChanged { gateway, active: false });
            Ok(())
        }

        #[pallet::call_index(4)]
        #[pallet::weight(10_000)]
        pub fn activate_gateway(origin: OriginFor<T>, gateway: T::AccountId) -> DispatchResult {
            ensure_root(origin)?;
            Gateways::<T>::try_mutate(&gateway, |info| {
                let info = info.as_mut().ok_or(Error::<T>::GatewayNotFound)?;
                info.active = true;
                Ok(())
            })?;
            Self::deposit_event(Event::GatewayStatusChanged { gateway, active: true });
            Ok(())
        }

        #[pallet::call_index(5)]
        #[pallet::weight(10_000)]
        pub fn suspend_device(origin: OriginFor<T>, device_id: DeviceId) -> DispatchResult {
            ensure_root(origin)?;
            Devices::<T>::try_mutate(&device_id, |info| {
                let info = info.as_mut().ok_or(Error::<T>::DeviceNotFound)?;
                info.active = false;
                Ok(())
            })?;
            Self::deposit_event(Event::DeviceStatusChanged { device_id, active: false });
            Ok(())
        }

        #[pallet::call_index(6)]
        #[pallet::weight(10_000)]
        pub fn activate_device(origin: OriginFor<T>, device_id: DeviceId) -> DispatchResult {
            ensure_root(origin)?;
            Devices::<T>::try_mutate(&device_id, |info| {
                let info = info.as_mut().ok_or(Error::<T>::DeviceNotFound)?;
                info.active = true;
                Ok(())
            })?;
            Self::deposit_event(Event::DeviceStatusChanged { device_id, active: true });
            Ok(())
        }
    }

    // HELPER FUNCTIONS

    impl<T: Config> Pallet<T> {
        /// Stronger registration payload (includes registrar account for binding)
        fn device_registration_payload(device_id: &DeviceId, public_key: &Public, registrar: &T::AccountId) -> Vec<u8> {
            (device_id, public_key, registrar).using_encoded(|e| e.to_vec())
        }

        /// Get all anchor IDs for a batch
        pub fn get_anchors_for_batch(batch_id: u64) -> Vec<u64> {
            AnchorsByBatch::<T>::get(batch_id).into_inner()
        }

        /// Get anchor by ID
        pub fn get_anchor(anchor_id: u64) -> Option<MonitoringAnchor<T>> {
            Anchors::<T>::get(anchor_id)
        }

        /// Check if batch has any non-Ok compliance in recent anchors
        pub fn has_compliance_issue(batch_id: u64) -> bool {
            let anchor_ids = Self::get_anchors_for_batch(batch_id);
            anchor_ids.iter().any(|&id| {
                if let Some(anchor) = Self::get_anchor(id) {
                    anchor.compliance_flag != ComplianceFlag::Ok
                } else {
                    false
                }
            })
        }

        /// Get last anchored timestamp for a batch-device pair
        pub fn get_last_anchor_ts(batch_id: u64, device_id: &DeviceId) -> u64 {
            LastAnchorToTs::<T>::get(batch_id, device_id).unwrap_or(0)
        }
    }
}