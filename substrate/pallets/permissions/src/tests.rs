// pallets/permissions/src/tests.rs

use crate::{mock::*, Error, Event, OrganizationStatus, OrganizationType};
use frame_support::{assert_noop, assert_ok};

#[test]
fn test_genesis_config() {
    new_test_ext().execute_with(|| {
        // Check that genesis organizations were created
        assert_eq!(Permissions::next_organization_id(), 4);
        
        // Check PharmaCorp (Manufacturer)
        let org1 = Permissions::organizations(0).unwrap();
        assert_eq!(org1.org_id, 0);
        assert_eq!(org1.account_id, 1);
        assert_eq!(org1.org_type, OrganizationType::Manufacturer);
        assert_eq!(org1.status, OrganizationStatus::Active);
        
        // Check account mapping
        assert_eq!(Permissions::account_to_org(1), Some(0));
        assert_eq!(Permissions::account_to_org(2), Some(1));
        
        // Check type indexing
        let manufacturers = Permissions::get_orgs_by_type(OrganizationType::Manufacturer);
        assert_eq!(manufacturers, vec![0]);
        
        let distributors = Permissions::get_orgs_by_type(OrganizationType::Distributor);
        assert_eq!(distributors, vec![1]);
    });
}

#[test]
fn register_organization_works() {
    new_test_ext().execute_with(|| {
        let caller = 100;
        let new_account = 200;
        let name = b"NewPharma".to_vec();
        
        // Only AdminOrigin (root for MVP) can register — signed origin must be rejected
        assert_noop!(
            Permissions::register_organization(
                RuntimeOrigin::signed(caller),
                new_account,
                name.clone(),
                OrganizationType::Manufacturer,
            ),
            sp_runtime::DispatchError::BadOrigin
        );

        // Root can register
        assert_ok!(Permissions::register_organization(
            RuntimeOrigin::root(),
            new_account,
            name.clone(),
            OrganizationType::Manufacturer,
        ));
        
        // Check storage
        let org = Permissions::organizations(4).unwrap();
        assert_eq!(org.org_id, 4);
        assert_eq!(org.account_id, new_account);
        assert_eq!(org.name.to_vec(), name);
        assert_eq!(org.org_type, OrganizationType::Manufacturer);
        assert_eq!(org.status, OrganizationStatus::Active);
        
        // Check account mapping
        assert_eq!(Permissions::account_to_org(new_account), Some(4));
        
        // Check type index
        let manufacturers = Permissions::get_orgs_by_type(OrganizationType::Manufacturer);
        assert!(manufacturers.contains(&4));
        
        // Check next ID incremented
        assert_eq!(Permissions::next_organization_id(), 5);
        
        // Check event
        System::assert_last_event(
            Event::OrganizationRegistered {
                org_id: 4,
                account_id: new_account,
                org_type: OrganizationType::Manufacturer,
            }
            .into(),
        );
    });
}

#[test]
fn register_duplicate_account_fails() {
    new_test_ext().execute_with(|| {
        let caller = 100;
        let existing_account = 1; // Already registered in genesis
        let name = b"DuplicatePharma".to_vec();
        
        // Try to register with existing account
        assert_noop!(
            Permissions::register_organization(
                RuntimeOrigin::root(),
                existing_account,
                name,
                OrganizationType::Manufacturer,
            ),
            Error::<Test>::AccountAlreadyRegistered
        );
    });
}

#[test]
fn register_long_name_fails() {
    new_test_ext().execute_with(|| {
        let caller = 100;
        let new_account = 200;
        // Name longer than 128 bytes
        let long_name = vec![b'A'; 129];
        
        assert_noop!(
            Permissions::register_organization(
                RuntimeOrigin::root(),
                new_account,
                long_name,
                OrganizationType::Manufacturer,
            ),
            Error::<Test>::NameTooLong
        );
    });
}

#[test]
fn suspend_organization_works() {
    new_test_ext().execute_with(|| {
        let org_id = 0; // PharmaCorp from genesis
        
        // Suspend organization
        assert_ok!(Permissions::suspend_organization(
            RuntimeOrigin::root(),
            org_id,
        ));
        
        // Check status changed
        let org = Permissions::organizations(org_id).unwrap();
        assert_eq!(org.status, OrganizationStatus::Suspended);
        
        // Check event
        System::assert_last_event(
            Event::OrganizationStatusChanged {
                org_id,
                status: OrganizationStatus::Suspended,
            }
            .into(),
        );
        
        // Check helper function
        assert!(!Permissions::is_active(&1));
        assert!(!Permissions::is_manufacturer(&1));
    });
}

#[test]
fn suspend_requires_root() {
    new_test_ext().execute_with(|| {
        let org_id = 0;
        let caller = 100;
        
        // Try to suspend without root
        assert_noop!(
            Permissions::suspend_organization(
                RuntimeOrigin::signed(caller),
                org_id,
            ),
            sp_runtime::DispatchError::BadOrigin
        );
    });
}

#[test]
fn reactivate_organization_works() {
    new_test_ext().execute_with(|| {
        let org_id = 0;
        
        // First suspend
        assert_ok!(Permissions::suspend_organization(
            RuntimeOrigin::root(),
            org_id,
        ));
        
        // Then reactivate
        assert_ok!(Permissions::reactivate_organization(
            RuntimeOrigin::root(),
            org_id,
        ));
        
        // Check status changed back
        let org = Permissions::organizations(org_id).unwrap();
        assert_eq!(org.status, OrganizationStatus::Active);
        
        // Check helper functions work again
        assert!(Permissions::is_active(&1));
        assert!(Permissions::is_manufacturer(&1));
    });
}

#[test]
fn update_organization_account_works() {
    new_test_ext().execute_with(|| {
        let org_id = 0;
        let old_account = 1;
        let new_account = 999;
        
        // Update account
        assert_ok!(Permissions::update_organization_account(
            RuntimeOrigin::root(),
            org_id,
            new_account,
        ));
        
        // Check old account mapping removed
        assert_eq!(Permissions::account_to_org(old_account), None);
        
        // Check new account mapping added
        assert_eq!(Permissions::account_to_org(new_account), Some(org_id));
        
        // Check organization updated
        let org = Permissions::organizations(org_id).unwrap();
        assert_eq!(org.account_id, new_account);
        
        // Check event
        System::assert_last_event(
            Event::OrganizationAccountUpdated {
                org_id,
                old_account,
                new_account,
            }
            .into(),
        );
    });
}

#[test]
fn update_to_existing_account_fails() {
    new_test_ext().execute_with(|| {
        let org_id = 0;
        let existing_account = 2; // MedDistrib account
        
        assert_noop!(
            Permissions::update_organization_account(
                RuntimeOrigin::root(),
                org_id,
                existing_account,
            ),
            Error::<Test>::AccountAlreadyRegistered
        );
    });
}

#[test]
fn helper_functions_work() {
    new_test_ext().execute_with(|| {
        // is_registered
        assert!(Permissions::is_registered(&1));
        assert!(!Permissions::is_registered(&999));
        
        // get_org_id
        assert_eq!(Permissions::get_org_id(&1), Some(0));
        assert_eq!(Permissions::get_org_id(&2), Some(1));
        
        // get_org_by_account
        let org = Permissions::get_org_by_account(&1).unwrap();
        assert_eq!(org.org_id, 0);
        assert_eq!(org.org_type, OrganizationType::Manufacturer);
        
        // is_manufacturer
        assert!(Permissions::is_manufacturer(&1));
        assert!(!Permissions::is_manufacturer(&2));
        
        // is_distributor
        assert!(Permissions::is_distributor(&2));
        assert!(!Permissions::is_distributor(&1));
        
        // is_pharmacy
        assert!(Permissions::is_pharmacy(&3));
        assert!(!Permissions::is_pharmacy(&1));
        
        // is_regulator
        assert!(Permissions::is_regulator(&4));
        assert!(!Permissions::is_regulator(&1));
        
        // is_active
        assert!(Permissions::is_active(&1));
        assert!(Permissions::is_active(&2));
    });
}

#[test]
fn ensure_org_type_works() {
    new_test_ext().execute_with(|| {
        // Valid manufacturer
        assert_ok!(
            Permissions::ensure_org_type(&1, OrganizationType::Manufacturer)
        );
        
        // Wrong type
        assert_noop!(
            Permissions::ensure_org_type(&1, OrganizationType::Distributor),
            Error::<Test>::NotAuthorized
        );
        
        // Unregistered account
        assert_noop!(
            Permissions::ensure_org_type(&999, OrganizationType::Manufacturer),
            Error::<Test>::OrganizationNotFound
        );
        
        // Suspended organization
        assert_ok!(Permissions::suspend_organization(RuntimeOrigin::root(), 0));
        assert_noop!(
            Permissions::ensure_org_type(&1, OrganizationType::Manufacturer),
            Error::<Test>::OrganizationSuspended
        );
    });
}

#[test]
fn get_orgs_by_type_works() {
    new_test_ext().execute_with(|| {
        let manufacturers = Permissions::get_orgs_by_type(OrganizationType::Manufacturer);
        assert_eq!(manufacturers, vec![0]);
        
        let distributors = Permissions::get_orgs_by_type(OrganizationType::Distributor);
        assert_eq!(distributors, vec![1]);
        
        let pharmacies = Permissions::get_orgs_by_type(OrganizationType::Pharmacy);
        assert_eq!(pharmacies, vec![2]);
        
        let regulators = Permissions::get_orgs_by_type(OrganizationType::Regulator);
        assert_eq!(regulators, vec![3]);
        
        // Register another manufacturer
        assert_ok!(Permissions::register_organization(
            RuntimeOrigin::root(),
            200,
            b"NewMfg".to_vec(),
            OrganizationType::Manufacturer,
        ));
        
        let manufacturers = Permissions::get_orgs_by_type(OrganizationType::Manufacturer);
        assert_eq!(manufacturers, vec![0, 4]);
    });
}