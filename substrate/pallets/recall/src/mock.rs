use crate as pallet_recall;
use frame_support::{derive_impl, traits::UnixTime};
use frame_system::EnsureRoot;
use sp_runtime::BuildStorage;
use core::cell::Cell;

type Block = frame_system::mocking::MockBlock<Test>;

// ===== MOCK UNIX TIME =====

thread_local! {
    static MOCK_TIME: Cell<u64> = Cell::new(1_000_000);
}

pub struct MockTime;

impl MockTime {
    pub fn set(ts: u64) { MOCK_TIME.with(|t| t.set(ts)); }
}

impl UnixTime for MockTime {
    fn now() -> core::time::Duration {
        core::time::Duration::from_secs(MOCK_TIME.with(|t| t.get()))
    }
}

// ===== RUNTIME =====

#[frame_support::runtime]
mod runtime {
    #[runtime::runtime]
    #[runtime::derive(
        RuntimeCall, RuntimeEvent, RuntimeError, RuntimeOrigin,
        RuntimeFreezeReason, RuntimeHoldReason, RuntimeSlashReason,
        RuntimeLockId, RuntimeTask, RuntimeViewFunction
    )]
    pub struct Test;

    #[runtime::pallet_index(0)]
    pub type System = frame_system::Pallet<Test>;

    #[runtime::pallet_index(1)]
    pub type Permissions = pallet_permissions;

    #[runtime::pallet_index(2)]
    pub type PharmaProduct = pallet_pharma_product;

    #[runtime::pallet_index(3)]
    pub type Recall = pallet_recall;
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

impl pallet_recall::Config for Test {
    type RuntimeEvent = RuntimeEvent;
}

pub fn new_test_ext() -> sp_io::TestExternalities {
    let mut t = frame_system::GenesisConfig::<Test>::default()
        .build_storage()
        .unwrap();

    pallet_permissions::GenesisConfig::<Test> {
        organizations: vec![
            (1, b"PharmaCorp".to_vec(), pallet_permissions::OrganizationType::Manufacturer),
            (2, b"MedDistrib".to_vec(), pallet_permissions::OrganizationType::Distributor),
            (3, b"CityPharmacy".to_vec(), pallet_permissions::OrganizationType::Pharmacy),
            (4, b"NAFDAC".to_vec(), pallet_permissions::OrganizationType::Regulator),
        ],
    }
    .assimilate_storage(&mut t)
    .unwrap();

    let mut ext = sp_io::TestExternalities::new(t);
    ext.execute_with(|| System::set_block_number(1));
    ext
}