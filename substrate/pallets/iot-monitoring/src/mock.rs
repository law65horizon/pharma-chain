use crate as pallet_iot_monitoring;
use frame_support::{
    derive_impl,
    traits::{ConstU64, UnixTime},
};
use frame_system::EnsureRoot;
use sp_runtime::BuildStorage;
use core::cell::Cell;

type Block = frame_system::mocking::MockBlock<Test>;

// ===== MOCK UNIX TIME =====
// A thread-local clock tests can set freely.
// The pallet reads T::UnixTime::now() — this is what it gets.

thread_local! {
    static MOCK_TIME: Cell<u64> = Cell::new(1_000_000); // default: some plausible unix ts
}

pub struct MockTime;

impl MockTime {
    pub fn set(ts: u64) {
        MOCK_TIME.with(|t| t.set(ts));
    }

    pub fn get() -> u64 {
        MOCK_TIME.with(|t| t.get())
    }
}

impl UnixTime for MockTime {
    fn now() -> core::time::Duration {
        core::time::Duration::from_secs(MockTime::get())
    }
}

// ===== RUNTIME =====

#[frame_support::runtime]
mod runtime {
    #[runtime::runtime]
    #[runtime::derive(
        RuntimeCall,
        RuntimeEvent,
        RuntimeError,
        RuntimeOrigin,
        RuntimeFreezeReason,
        RuntimeHoldReason,
        RuntimeSlashReason,
        RuntimeLockId,
        RuntimeTask,
        RuntimeViewFunction
    )]
    pub struct Test;

    #[runtime::pallet_index(0)]
    pub type System = frame_system::Pallet<Test>;

    #[runtime::pallet_index(1)]
    pub type Permissions = pallet_permissions;

    #[runtime::pallet_index(2)]
    pub type PharmaProduct = pallet_pharma_product;

    #[runtime::pallet_index(3)]
    pub type IotMonitoring = pallet_iot_monitoring;
}

#[derive_impl(frame_system::config_preludes::TestDefaultConfig)]
impl frame_system::Config for Test {
    type Block = Block;
}

impl pallet_permissions::Config for Test {
    type RuntimeEvent = RuntimeEvent;
    type AdminOrigin = EnsureRoot<u64>;
    type RegulatorOrigin = EnsureRoot<u64>;
}

impl pallet_pharma_product::Config for Test {
    type RuntimeEvent = RuntimeEvent;
    type UnixTime = MockTime;
}

impl pallet_iot_monitoring::Config for Test {
    type RuntimeEvent = RuntimeEvent;
    type UnixTime = MockTime;
    type AdminOrigin = EnsureRoot<u64>;
}

// ===== TEST EXTERNALITIES =====

pub fn new_test_ext() -> sp_io::TestExternalities {
    let mut t = frame_system::GenesisConfig::<Test>::default()
        .build_storage()
        .unwrap();

    // Genesis orgs:
    //   account 1 → org 0 → Manufacturer  (PharmaCorp)
    //   account 2 → org 1 → Distributor   (MedDistrib)
    //   account 3 → org 2 → Pharmacy      (CityPharmacy)
    //   account 4 → org 3 → Regulator     (FDA)
    pallet_permissions::GenesisConfig::<Test> {
        organizations: vec![
            (1, b"PharmaCorp".to_vec(), pallet_permissions::OrganizationType::Manufacturer),
            (2, b"MedDistrib".to_vec(), pallet_permissions::OrganizationType::Distributor),
            (3, b"CityPharmacy".to_vec(), pallet_permissions::OrganizationType::Pharmacy),
            (4, b"FDA".to_vec(), pallet_permissions::OrganizationType::Regulator),
        ],
    }
    .assimilate_storage(&mut t)
    .unwrap();

    let mut ext = sp_io::TestExternalities::new(t);
    ext.execute_with(|| {
        System::set_block_number(1);
        MockTime::set(1_000_000);
    });
    ext
}

// ===== HELPERS =====

/// Register a product and batch owned by account 1 (manufacturer org 0).
/// Returns (product_id, batch_id).
pub fn create_test_batch() -> (u64, u64) {
    assert!(PharmaProduct::register_product(
        RuntimeOrigin::signed(1),
        b"Aspirin".to_vec(),
        b"Bayer Aspirin".to_vec(),
        b"Tablet".to_vec(),
        b"500mg".to_vec(),
        b"NDC-12345".to_vec(),
        20,
        80,
    )
    .is_ok());

    assert!(PharmaProduct::create_batch(
        RuntimeOrigin::signed(1),
        0,
        100,
        10000,
        5000,
        b"Facility A".to_vec(),
    )
    .is_ok());

    (0, 0)
}

/// Build a valid registration payload and sign it with an ed25519 keypair.
/// Returns (public_key, signature, device_id).
pub fn make_device(seed: u8) -> (sp_core::ed25519::Public, sp_core::ed25519::Signature, crate::pallet::DeviceIdOf) {
    use sp_core::Pair;
    let pair = sp_core::ed25519::Pair::from_seed(&[seed; 32]);
    let public = pair.public();

    let device_id_raw = [seed; 8]; // 8-byte device ID, unique per seed
    let device_id: crate::pallet::DeviceIdOf =
        device_id_raw.to_vec().try_into().expect("device id too long");

    let payload = pallet_iot_monitoring::Pallet::<Test>::build_registration_payload(
        &device_id,
        &public,
    );
    let signature = pair.sign(&payload);

    (public, signature, device_id)
}

/// Build a valid anchor payload and sign it.
pub fn sign_anchor(
    seed: u8,
    batch_id: u64,
    device_id: &crate::pallet::DeviceIdOf,
    compliance_flag: &crate::pallet::ComplianceFlag,
    merkle_root: sp_core::H256,
    from_ts: u64,
    to_ts: u64,
    storage_uri: &frame_support::BoundedVec<u8, frame_support::traits::ConstU32<256>>,
) -> sp_core::ed25519::Signature {
    use sp_core::Pair;
    let pair = sp_core::ed25519::Pair::from_seed(&[seed; 32]);
    let payload = pallet_iot_monitoring::Pallet::<Test>::build_anchor_payload(
        batch_id,
        device_id,
        compliance_flag,
        &merkle_root,
        from_ts,
        to_ts,
        storage_uri,
    );
    pair.sign(&payload)
}