use crate as pallet_custody_transfer;
use frame_support::{
    derive_impl,
    traits::{ConstU16, ConstU64}
};
use sp_runtime::{BuildStorage, traits::{BlakeTwo256, IdentityLookup}};

type Block = frame_system::mocking::MockBlock<Test>;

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

    #[runtime::pallet_index(3)]
	pub type CustodyTransfer = pallet_custody_transfer;
}

// System pallet configuration
#[derive_impl(frame_system::config_preludes::TestDefaultConfig)]
impl frame_system::Config for Test {
    type Block = Block;
}

impl pallet_permissions::Config for Test {
    type RuntimeEvent = RuntimeEvent;
}

impl pallet_pharma_product::Config for Test {
    type RuntimeEvent = RuntimeEvent;
}

impl pallet_custody_transfer::Config for Test {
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
            (4, b"FDA".to_vec(), pallet_permissions::OrganizationType::Regulator),
        ]
    }
    .assimilate_storage(&mut t)
    .unwrap();

    let mut ext = sp_io::TestExternalities::new(t);
    ext.execute_with(|| System::set_block_number(1));
    ext
}

// Helper function to create a test product and batch
pub fn create_test_batch() -> (u64, u64) {
    // Register product
    assert!(PharmaProduct::register_product(
        RuntimeOrigin::signed(1), // Manufacturer
        b"Aspirin".to_vec(),
        b"Bayer Aspirin".to_vec(),
        b"Tablet".to_vec(),
        b"500mg".to_vec(),
        b"NDC-12345".to_vec(),
        20,
        80,
    ).is_ok());

    // Create batch
    assert!(PharmaProduct::create_batch(
        RuntimeOrigin::signed(1),
        0, // product_id
        100,
        10000,
        5000,
        b"Facility A".to_vec(),
    ).is_ok());

    (0, 0) // (product_id, batch_id)
}