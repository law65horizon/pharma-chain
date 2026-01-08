// pallets/pharma-product/src/tests.rs

use crate::{mock::*, Error, Event, BatchStatus};
use frame_support::{assert_noop, assert_ok};

#[test]
fn register_product_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1; // PharmaCorp from genesis
        
        // Register a product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,  // 2.0°C
            80,  // 8.0°C
        ));
        
        // Check storage
        let product = PharmaProduct::products(0).unwrap();
        assert_eq!(product.product_id, 0);
        assert_eq!(product.manufacturer_org_id, 0); // org_id for account 1
        assert_eq!(product.generic_name.to_vec(), b"Aspirin".to_vec());
        assert_eq!(product.brand_name.to_vec(), b"Bayer Aspirin".to_vec());
        assert_eq!(product.storage_temp_min, 20);
        assert_eq!(product.storage_temp_max, 80);
        
        // Check manufacturer's product list
        let products = PharmaProduct::get_products_by_manufacturer(0);
        assert_eq!(products, vec![0]);
        
        // Check next ID incremented
        assert_eq!(PharmaProduct::next_product_id(), 1);
        
        // Check event
        System::assert_last_event(
            Event::ProductRegistered {
                product_id: 0,
                manufacturer_org_id: 0,
            }
            .into(),
        );
    });
}

#[test]
fn register_product_only_manufacturer() {
    new_test_ext().execute_with(|| {
        let distributor = 2; // Not a manufacturer
        
        // Try to register product as distributor
        assert_noop!(
            PharmaProduct::register_product(
                RuntimeOrigin::signed(distributor),
                b"Aspirin".to_vec(),
                b"Bayer Aspirin".to_vec(),
                b"Tablet".to_vec(),
                b"500mg".to_vec(),
                b"NDC-12345-678-90".to_vec(),
                20,
                80,
            ),
            pallet_permissions::Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn register_product_invalid_temperature_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Try to register with min > max
        assert_noop!(
            PharmaProduct::register_product(
                RuntimeOrigin::signed(manufacturer),
                b"Aspirin".to_vec(),
                b"Bayer Aspirin".to_vec(),
                b"Tablet".to_vec(),
                b"500mg".to_vec(),
                b"NDC-12345-678-90".to_vec(),
                80,  // min > max
                20,
            ),
            Error::<Test>::InvalidTemperatureRange
        );
    });
}

#[test]
fn register_product_name_too_long_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        let long_name = vec![b'A'; 129]; // Exceeds 128 limit
        
        assert_noop!(
            PharmaProduct::register_product(
                RuntimeOrigin::signed(manufacturer),
                long_name,
                b"Brand".to_vec(),
                b"Tablet".to_vec(),
                b"500mg".to_vec(),
                b"NDC-12345".to_vec(),
                20,
                80,
            ),
            Error::<Test>::ValueTooLong
        );
    });
}

#[test]
fn create_batch_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // First register a product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        // Create a batch
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,  // product_id
            100,  // manufacturing_date (block 100)
            10000,  // expiration_date (block 10000)
            5000,  // quantity
            b"Facility A".to_vec(),
        ));
        
        // Check storage
        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.batch_id, 0);
        assert_eq!(batch.product_id, 0);
        assert_eq!(batch.manufacturing_date, 100);
        assert_eq!(batch.expiration_date, 10000);
        assert_eq!(batch.quantity, 5000);
        assert_eq!(batch.current_custodian_org_id, 0); // manufacturer
        assert_eq!(batch.status, BatchStatus::Active);
        
        // Check product's batch list
        let batches = PharmaProduct::get_batches_for_product(0);
        assert_eq!(batches, vec![0]);
        
        // Check manufacturer's inventory
        let inventory = PharmaProduct::get_batches_for_custodian(0);
        assert_eq!(inventory, vec![0]);
        
        // Check next ID incremented
        assert_eq!(PharmaProduct::next_batch_id(), 1);
        
        // Check event
        System::assert_last_event(
            Event::BatchCreated {
                batch_id: 0,
                product_id: 0,
                manufacturer_org_id: 0,
                quantity: 5000,
            }
            .into(),
        );
    });
}

#[test]
fn create_batch_product_not_found_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Try to create batch for non-existent product
        assert_noop!(
            PharmaProduct::create_batch(
                RuntimeOrigin::signed(manufacturer),
                999,  // non-existent product
                100,
                10000,
                5000,
                b"Facility A".to_vec(),
            ),
            Error::<Test>::ProductNotFound
        );
    });
}

#[test]
fn create_batch_wrong_manufacturer_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer1 = 1;
        let manufacturer2 = 100;
        
        // Register manufacturer2
        assert_ok!(Permissions::register_organization(
            RuntimeOrigin::signed(manufacturer2),
            manufacturer2,
            b"OtherPharma".to_vec(),
            pallet_permissions::OrganizationType::Manufacturer,
        ));
        
        // manufacturer1 registers a product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer1),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        // manufacturer2 tries to create batch for manufacturer1's product
        assert_noop!(
            PharmaProduct::create_batch(
                RuntimeOrigin::signed(manufacturer2),
                0,  // manufacturer1's product
                100,
                10000,
                5000,
                b"Facility A".to_vec(),
            ),
            Error::<Test>::NotAManufacturer
        );
    });
}

#[test]
fn create_batch_invalid_dates_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Register product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        // Try with expiration before manufacturing
        assert_noop!(
            PharmaProduct::create_batch(
                RuntimeOrigin::signed(manufacturer),
                0,
                10000,  // manufacturing
                100,    // expiration (before manufacturing!)
                5000,
                b"Facility A".to_vec(),
            ),
            Error::<Test>::InvalidExpirationDate
        );
    });
}

#[test]
fn create_batch_zero_quantity_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Register product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        // Try with zero quantity
        assert_noop!(
            PharmaProduct::create_batch(
                RuntimeOrigin::signed(manufacturer),
                0,
                100,
                10000,
                0,  // zero quantity!
                b"Facility A".to_vec(),
            ),
            Error::<Test>::InvalidQuantity
        );
    });
}

#[test]
fn update_batch_status_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Register product and create batch
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,
            100,
            10000,
            5000,
            b"Facility A".to_vec(),
        ));
        
        // Update status (custodian can do this)
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(manufacturer),
            0,
            BatchStatus::InTransit,
        ));
        
        // Check updated
        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.status, BatchStatus::InTransit);
        
        // Check event
        System::assert_last_event(
            Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Active,
                new_status: BatchStatus::InTransit,
            }
            .into(),
        );
    });
}

#[test]
fn update_batch_status_not_custodian_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        let distributor = 2;
        
        // Register product and create batch
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,
            100,
            10000,
            5000,
            b"Facility A".to_vec(),
        ));
        
        // Distributor (not custodian) tries to update status
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(distributor),
                0,
                BatchStatus::Quarantined,
            ),
            Error::<Test>::NotCustodian
        );
    });
}

#[test]
fn update_batch_custodian_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Register product and create batch
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,
            100,
            10000,
            5000,
            b"Facility A".to_vec(),
        ));
        
        // Update custodian (root only for now)
        assert_ok!(PharmaProduct::update_batch_custodian(
            RuntimeOrigin::root(),
            0,  // batch_id
            1,  // new custodian (distributor org_id)
        ));
        
        // Check updated
        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.current_custodian_org_id, 1);
        
        // Check old custodian inventory
        // let old_inventory = PharmaProduct::get_batches_for_custodian(0);
        // assert_eq!(old_inventory, vec![]);
        
        // Check new custodian inventory
        let new_inventory = PharmaProduct::get_batches_for_custodian(1);
        assert_eq!(new_inventory, vec![0]);
        
        // Check event
        System::assert_last_event(
            Event::BatchCustodianUpdated {
                batch_id: 0,
                old_custodian: 0,
                new_custodian: 1,
            }
            .into(),
        );
    });
}

#[test]
fn helper_functions_work() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        
        // Register product
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        // Create batch
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,
            100,
            10000,
            5000,
            b"Facility A".to_vec(),
        ));
        
        // Test helper functions
        assert!(PharmaProduct::product_exists(0));
        assert!(!PharmaProduct::product_exists(999));
        
        assert!(PharmaProduct::batch_exists(0));
        assert!(!PharmaProduct::batch_exists(999));
        
        assert!(PharmaProduct::is_batch_active(0));
        
        assert_eq!(PharmaProduct::get_batch_custodian(0), Some(0));
        
        let products = PharmaProduct::get_products_by_manufacturer(0);
        assert_eq!(products, vec![0]);
        
        let batches = PharmaProduct::get_batches_for_product(0);
        assert_eq!(batches, vec![0]);
        
        let inventory = PharmaProduct::get_batches_for_custodian(0);
        assert_eq!(inventory, vec![0]);
    });
}

#[test]
fn ensure_is_custodian_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        let distributor = 2;
        
        // Register product and create batch
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(),
            b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(),
            b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(),
            20,
            80,
        ));
        
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0,
            100,
            10000,
            5000,
            b"Facility A".to_vec(),
        ));
        
        // Manufacturer is custodian
        assert_ok!(PharmaProduct::ensure_is_custodian(&manufacturer, 0));
        
        // Distributor is not custodian
        assert_noop!(
            PharmaProduct::ensure_is_custodian(&distributor, 0),
            Error::<Test>::NotCustodian
        );
    });
}