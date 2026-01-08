use crate as pallet_template;
use frame_support::derive_impl;
use sp_runtime::{AccountId32, BuildStorage};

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
    pub type Balances = pallet_balances::Pallet<Test>;

	#[runtime::pallet_index(2)]
	pub type Template = pallet_template::Pallet<Test>;
}

#[derive_impl(frame_system::config_preludes::TestDefaultConfig)]
impl frame_system::Config for Test {
	type Block = Block;

	type AccountData = pallet_balances::AccountData<u128>;

	 // ✅ FIXED
    // type AccountId = AccountId32;
    // type Lookup = sp_runtime::traits::IdentityLookup<AccountId32>;
}

impl pallet_template::Config for Test {
	type RuntimeEvent = RuntimeEvent;
	type WeightInfo = ();
}

impl pallet_balances::Config for Test {
    type RuntimeEvent = RuntimeEvent;
    type Balance = u128;
    type DustRemoval = ();
    type ExistentialDeposit = frame_support::traits::ConstU128<1>;
    type AccountStore = System;
    type MaxLocks = ();
    type MaxReserves = ();
    type ReserveIdentifier = [u8; 8];
    type FreezeIdentifier = ();
    type MaxFreezes = ();
    type RuntimeHoldReason = RuntimeHoldReason;
    type RuntimeFreezeReason = RuntimeFreezeReason;
	type WeightInfo = ();
	type DoneSlashHandler = ();
}


// Build genesis storage according to the mock runtime.
pub fn new_test_ext() -> sp_io::TestExternalities {
	// frame_system::GenesisConfig::<Test>::default().build_storage().unwrap().into()
	let initial_balances: Vec<(u64, u128)> = vec![
        (0u64, 1_000_000_000_000),
        (1u64, 2_000_000_000_000),
    ];

	let mut t = frame_system::GenesisConfig::<Test>::default()
	   .build_storage()
	   .unwrap();

	pallet_balances::GenesisConfig::<Test> {
		balances: initial_balances,
		dev_accounts: None
	}
	.assimilate_storage(&mut t)
	.unwrap();

	t.into()
	

}
