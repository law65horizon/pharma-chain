#![cfg_attr(not(feature = "std"), no_std)]


extern crate alloc;
pub use pallet::*;

#[frame_support::pallet]
pub mod pallet {
    use super::*;
    use frame_support::{pallet_prelude::*, sp_runtime::traits::{Verify, Hash},};
    use frame_system::pallet_prelude::*;
    use pallet_permissions::{self};
    use pallet_pharma_product::{self, BatchStatus};
    use alloc::vec::Vec;
    use sp_core::{H256, ed25519::{Public, Signature,}};

    type DeviceId = BoundedVec<u8, ConstU32<32>>;
    type BatchId = u64;
    type AnchorId = u64;

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    pub enum ComplianceFlag {
        Ok,
        TempBreach,
        HumidityBreach,
        ShockDetected,
        DeviceOffline,
        ManualReviewOffline
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[scale_info(skip_type_params(T))]
    pub struct DeviceInfo<T: Config> {
        pub owner_org: u64,
        pub registered_by: T::AccountId,
        pub public_key: Public,
        pub active: bool,
    }

    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[scale_info(skip_type_params(T))]
    pub struct GateWayInfo {
        pub owner_org: u64,
        pub active: bool,
        // pub suspicion_score: u32,
    }


    #[derive(Clone, Encode, Decode, Eq, PartialEq, RuntimeDebug, TypeInfo, MaxEncodedLen, DecodeWithMemTracking, )]
    #[scale_info(skip_type_params(T))]
    pub struct  MonitoringAnchor<T:Config> {
        pub id: AnchorId,
        pub product_id: u64,
        pub batch_id: BatchId,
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
    }

    #[pallet::storage]
    #[pallet::getter(fn devices)]
    pub type Devices<T> = StorageMap<_, Blake2_128Concat, DeviceId, DeviceInfo<T>, OptionQuery>;

    #[pallet::storage]
    #[pallet::getter(fn gateways)]
    pub type GateWays<T: Config> = StorageMap<_, Blake2_128Concat, T::AccountId, GateWayInfo, OptionQuery>;

    #[pallet::storage]
    #[pallet::getter(fn anchors)]
    pub type Anchors<T> = StorageMap<
       _,
       Blake2_128Concat,
       u64, //anchor id
       MonitoringAnchor<T>,
       OptionQuery,
    >;

    #[pallet::storage]
    #[pallet::getter(fn anchors_by_batch)]
    pub type AnchorsByBatch<T> = StorageMap<
       _,
       Blake2_128Concat,
       u64, //batch id
       BoundedVec<u64, ConstU32<10_000>>,
       ValueQuery,
    >;

    // #[pallet::storage]
    // pub type AuditChallenges<T> =
    //     StorageMap<_, Blake2_128Concat, u64, AuditChallenge<T::BlockNumber>>;

    /// Last anchor end time (for monotonic enforcement)
    #[pallet::storage]
    pub type LastAnchorTs<T> = StorageDoubleMap<
        _,
        Blake2_128Concat, BatchId,
        Blake2_128Concat, DeviceId,
        u64,
        OptionQuery
    >;

    #[pallet::storage]
    pub type NextAnchorId<T> = StorageValue<_, AnchorId, ValueQuery>;

    #[pallet::event]
    #[pallet::generate_deposit(pub(super) fn deposit_event)]
    pub enum Event<T: Config> {
        AnchorSubmitted {
            anchor_id: u64,
            batch_id: u64,
            gateway: T::AccountId,
            compliance_flag: ComplianceFlag
        },

        DeviceRegistered {
            device_id: DeviceId,
            owner_org: u64
        },

        GateWayRegistered {
            owner_org: u64
        },


        GateWayStatusChanged {
            gateway: T::AccountId,
            active: bool
        }, 

        DeviceStatusChanged {
            device_id: DeviceId,
            active: bool
        },

    }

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

    #[pallet::call]
    impl<T: Config> Pallet<T> {
        #[pallet::call_index(0)]
        #[pallet::weight(10_000)]
        pub fn register_device(
            origin: OriginFor<T>,
            device_id: DeviceId,
            public_key: Public,
            device_signature: Signature
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;

            ensure!(
                !Devices::<T>::contains_key(&device_id),
                Error::<T>::DeviceAlreadyRegistered
            );

            let caller_org_id = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            let payload = Self::registration_payload(&device_id, &public_key);

            ensure!(
                device_signature.verify(&payload[..], &public_key),
                Error::<T>::InvalidSignature
            );

            Devices::<T>::insert(&device_id, DeviceInfo {
                public_key,
                owner_org: caller_org_id,
                active: true,
                registered_by: who
            });

            Self::deposit_event(Event::DeviceRegistered { device_id, owner_org: caller_org_id });

            Ok(())
        }

        #[pallet::call_index(1)]
        #[pallet::weight(10_000)]
        pub fn register_gateway(
            origin: OriginFor<T>,
        ) -> DispatchResult {
            let who = ensure_signed(origin)?;
            let caller = pallet_permissions::Pallet::<T>::get_org_id(&who)
                .ok_or(Error::<T>::OrganizationNotFound)?;

            ensure!(
                !GateWays::<T>::contains_key(&who),
                Error::<T>::GatewayAlreadyRegistered
            );

            GateWays::<T>::insert(&who, GateWayInfo {
                owner_org: caller,
                active: true
            });

            Self::deposit_event(Event::GateWayRegistered {  owner_org: caller });

            Ok(())
        }

        #[pallet::call_index(2)]
        #[pallet::weight(10_000)]
        pub fn submit_anchor(
            origin: OriginFor<T>,
            batch_id: u64,
            compliance_flag: ComplianceFlag,
            device_id: DeviceId,
            merkle_root: H256,
            from_ts: u64,
            to_ts: u64,
            storage_uri: Vec<u8>
        ) -> DispatchResult {
            let gateway = ensure_signed(origin)?;

            let gateway_info = GateWays::<T>::get(&gateway)
                .ok_or(Error::<T>::InactiveGateway)?;
            ensure!(gateway_info.active, Error::<T>::InactiveGateway);

            let device = Devices::<T>::get(&device_id)
                .ok_or(Error::<T>::InactiveDevice)?;

            ensure!(
                device.owner_org == gateway_info.owner_org,
                Error::<T>::NotAuthorized,
            );

            ensure!(
                device.active,
                Error::<T>::InactiveDevice
            );

            let batch = pallet_pharma_product::Pallet::<T>::batches(batch_id)
                .ok_or(Error::<T>::BatchNotFound)?;

            ensure!(
                batch.status == BatchStatus::Active || batch.status == BatchStatus::InTransit,
                Error::<T>::BatchNotActiveOrWrongCustodian
            );

            ensure!(
                batch.current_custodian_org_id == gateway_info.owner_org,
                Error::<T>::BatchNotActiveOrWrongCustodian
            );

            ensure!(
                from_ts <= to_ts,
                Error::<T>::InvalidTimestampRange
            );

            let last_to = LastAnchorTs::<T>::get(batch_id, &device_id).unwrap_or(0);
            ensure!(from_ts >= last_to, Error::<T>::OverlappingOrOutOfOrderTimestamp);

            // Optional: prevent future timestamps too far ahead
            // let now = T::UnixTime::now().as_secs();
            // ensure!(to_ts <= now + 300, Error::<T>::InvalidTimestampRange); // Max 5 min ahead

            let bouded_storage_uri = BoundedVec::<u8, ConstU32<256>>::try_from(storage_uri)
                .map_err(|_| Error::<T>::ValueTooLong)?;
            let anchor_id = NextAnchorId::<T>::get();
            NextAnchorId::<T>::put(anchor_id + 1);
            

            let anchor = MonitoringAnchor {
                id: anchor_id,
                batch_id,
                gateway: gateway.clone(),
                from_ts,
                to_ts,
                merkle_root, 
                storage_uri: bouded_storage_uri,
                compliance_flag: compliance_flag.clone(),
                product_id: batch.product_id,
                device_id: device_id.clone()
            };

            Anchors::<T>::insert(anchor_id, anchor);
            AnchorsByBatch::<T>::mutate(batch_id, |anchors| {
                anchors.try_push(anchor_id).map_err(|_| Error::<T>::ValueTooLong)
            })?;

            LastAnchorTs::<T>::insert(batch_id, &device_id, to_ts);

            Self::deposit_event(Event::AnchorSubmitted { anchor_id, batch_id, gateway, compliance_flag });

            Ok(())
            
        }

        // Root-only admin functions
        // #[pallet::call_index(3)]
        // #[pallet::weight(10_000)]
        // pub fn suspend_gateway(origin: OriginFor<T>, gateway: T::AccountId) -> DispatchResult {
        //     ensure_root(origin)?;
        //     Gateways::<T>::try_mutate(&gateway, |info| {
        //         let info = info.as_mut().ok_or(Error::<T>::GatewayNotFound)?;
        //         info.active = false;
        //         Ok(())
        //     })?;
        //     Self::deposit_event(Event::GatewayStatusChanged { gateway, active: false });
        //     Ok(())
        // }

        // #[pallet::call_index(4)]
        // #[pallet::weight(10_000)]
        // pub fn activate_gateway(origin: OriginFor<T>, gateway: T::AccountId) -> DispatchResult {
        //     ensure_root(origin)?;
        //     Gateways::<T>::try_mutate(&gateway, |info| {
        //         let info = info.as_mut().ok_or(Error::<T>::GatewayNotFound)?;
        //         info.active = true;
        //         Ok(())
        //     })?;
        //     Self::deposit_event(Event::GatewayStatusChanged { gateway, active: true });
        //     Ok(())
        // }

        // #[pallet::call_index(5)]
        // #[pallet::weight(10_000)]
        // pub fn suspend_device(origin: OriginFor<T>, device_id: DeviceId) -> DispatchResult {
        //     ensure_root(origin)?;
        //     Devices::<T>::try_mutate(&device_id, |info| {
        //         let info = info.as_mut().ok_or(Error::<T>::DeviceNotFound)?;
        //         info.active = false;
        //         Ok(())
        //     })?;
        //     Self::deposit_event(Event::DeviceStatusChanged { device_id, active: false });
        //     Ok(())
        // }

        // #[pallet::call_index(6)]
        // #[pallet::weight(10_000)]
        // pub fn activate_device(origin: OriginFor<T>, device_id: DeviceId) -> DispatchResult {
        //     ensure_root(origin)?;
        //     Devices::<T>::try_mutate(&device_id, |info| {
        //         let info = info.as_mut().ok_or(Error::<T>::DeviceNotFound)?;
        //         info.active = true;
        //         Ok(())
        //     })?;
        //     Self::deposit_event(Event::DeviceStatusChanged { device_id, active: true });
        //     Ok(())
        // }

        #[pallet::call_index(3)]
        #[pallet::weight(10_000)]
        pub fn suspend_gateway(
            origin: OriginFor<T>,
            gateway: T::AccountId,
        ) -> DispatchResult {
            ensure_root(origin)?;

            let mut gateway_info = GateWays::<T>::get(&gateway)
               .ok_or(Error::<T>::GatewayAlreadyRegistered)?;

            gateway_info.active = false;

            GateWays::<T>::insert(&gateway, gateway_info);

            Self::deposit_event(Event::GateWayStatusChanged { gateway, active: false });

            Ok(())
        }

        #[pallet::call_index(4)]
        #[pallet::weight(10_000)]
        pub fn activate_gateway(
            origin: OriginFor<T>,
            gateway: T::AccountId,
        ) -> DispatchResult {
            ensure_root(origin)?;

            let mut gateway_info = GateWays::<T>::get(&gateway)
               .ok_or(Error::<T>::GatewayAlreadyRegistered)?;

            gateway_info.active = true;

            GateWays::<T>::insert(&gateway, gateway_info);

            Self::deposit_event(Event::GateWayStatusChanged { gateway, active: true });

            Ok(())
        }
    }

    impl<T:Config> Pallet<T> {
        // fn registration_payload(
        //     device_id: &DeviceId,
        //     public_key: &Public,
        // ) -> Vec<u8> {
        //     (
        //         device_id,
        //         public_key,
        //         // <frame_system::Pallet<T>>::block_hash::<BlockNumberFor<T>>(Zero::zero()),
        //     )
        //         .using_encoded(|e| e.to_vec())
        // }
        fn registration_payload(device_id: &DeviceId, public_key: &Public) -> Vec<u8> {
    let mut payload = Vec::new();
    payload.extend_from_slice(device_id.as_slice());
    payload.extend_from_slice(&public_key.0);
    payload
}

    }


}