use crate as pallet_pharma_product;
use frame_support::{
    derive_impl,
    traits::{ConstU16, ConstU64, UnixTime},
};
use core::cell::Cell;
use frame_system::EnsureRoot;
use sp_runtime::{BuildStorage, traits::{BlakeTwo256, IdentityLookup}};

type Block = frame_system::mocking::MockBlock<Test>;

// ===== MOCK UNIX TIME =====
// A thread-local clock tests can advance freely.
// Default is 1_000_000 — well before any test expiration date.

thread_local! {
    static MOCK_TIME: Cell<u64> = Cell::new(1_000_000);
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

#[frame_support::runtime]
mod runtime {
	// The main runtime
	#[runtime::runtime]
	// Runtime Types to be generated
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
}

// System pallet configuration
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

pub fn new_test_ext() -> sp_io::TestExternalities {
    let mut t = frame_system::GenesisConfig::<Test>::default()
        .build_storage()
        .unwrap();

    pallet_permissions::GenesisConfig::<Test> {
        organizations: vec![
            (1, b"PharmaCorp".to_vec(), pallet_permissions::OrganizationType::Manufacturer),
            (2, b"MedDistrib".to_vec(), pallet_permissions::OrganizationType::Distributor),
            (3, b"CityPharmacy".to_vec(), pallet_permissions::OrganizationType::Pharmacy),
            (4, b"FDA".to_vec(), pallet_permissions::OrganizationType::Regulator),
        ]
    }
    .assimilate_storage(&mut t)
    .unwrap();

    let mut ext = sp_io::TestExternalities::new(t);
    ext.execute_with(|| System::set_block_number(1));
    ext
}