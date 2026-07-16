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
            500_000,   // manufacturing_date (unix ts, before MockTime default)
            2_000_000, // expiration_date (unix ts, after MockTime default)
            5000,  // quantity
            b"Facility A".to_vec(),
        ));
        
        // Check storage
        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.batch_id, 0);
        assert_eq!(batch.product_id, 0);
        assert_eq!(batch.manufacturing_date, 500_000);
        assert_eq!(batch.expiration_date, 2_000_000);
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
            RuntimeOrigin::root(),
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
                2_000_000, // manufacturing
                500_000,   // expiration (before manufacturing!)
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
        let regulator = 4;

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

        // Custodian can quarantine an Active batch
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(manufacturer),
            0,
            BatchStatus::Quarantined,
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);

        // Only a regulator can release Quarantined → Active
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(regulator),
            0,
            BatchStatus::Active,
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);

        // Active → InTransit is blocked here (custody-transfer owns that path)
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(manufacturer),
                0,
                BatchStatus::InTransit,
            ),
            Error::<Test>::InvalidStatusTransition
        );

        // Check event from the last successful call
        System::assert_last_event(
            Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Quarantined,
                new_status: BatchStatus::Active,
                triggered_by: crate::pallet::TriggerSource::DirectCall { org_id: 3 }, // regulator = org 3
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
fn mark_in_transit_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));

        // Simulate custody-transfer calling mark_in_transit
        assert_ok!(PharmaProduct::mark_in_transit(0, 42));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.status, BatchStatus::InTransit);

        System::assert_last_event(
            Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Active,
                new_status: BatchStatus::InTransit,
                triggered_by: crate::pallet::TriggerSource::TransferInitiated { transfer_id: 42 },
            }
            .into(),
        );
    });
}

#[test]
fn mark_in_transit_already_in_transit_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));

        assert_ok!(PharmaProduct::mark_in_transit(0, 0));

        // Calling again while already InTransit must fail
        assert_noop!(
            PharmaProduct::mark_in_transit(0, 1),
            Error::<Test>::InvalidBatchStatus
        );
    });
}

#[test]
fn complete_transfer_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        let distributor_org_id = 1; // org_id from genesis

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));
        assert_ok!(PharmaProduct::mark_in_transit(0, 0));

        // Simulate custody-transfer completing the handover
        assert_ok!(PharmaProduct::complete_transfer(0, distributor_org_id, 0));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.current_custodian_org_id, distributor_org_id);
        assert_eq!(batch.status, BatchStatus::Active);

        // Old custodian inventory cleared
        let old_inventory = PharmaProduct::get_batches_for_custodian(0);
        assert_eq!(old_inventory, vec![0u64; 0]);

        // New custodian inventory updated
        let new_inventory = PharmaProduct::get_batches_for_custodian(distributor_org_id);
        assert_eq!(new_inventory, vec![0]);

        System::assert_last_event(
            Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::InTransit,
                new_status: BatchStatus::Active,
                triggered_by: crate::pallet::TriggerSource::TransferCompleted { transfer_id: 0 },
            }
            .into(),
        );
    });
}

#[test]
fn complete_transfer_not_in_transit_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));

        // Batch is Active — complete_transfer must reject it
        assert_noop!(
            PharmaProduct::complete_transfer(0, 1, 0),
            Error::<Test>::InvalidBatchStatus
        );
    });
}

#[test]
fn restore_after_rejection_works() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));
        assert_ok!(PharmaProduct::mark_in_transit(0, 0));

        // Simulate distributor rejecting — batch goes back to Active
        assert_ok!(PharmaProduct::restore_after_rejection(0, BatchStatus::Active, 0));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.status, BatchStatus::Active);
        // Custodian must be unchanged — still the manufacturer
        assert_eq!(batch.current_custodian_org_id, 0);

        System::assert_last_event(
            Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::InTransit,
                new_status: BatchStatus::Active,
                triggered_by: crate::pallet::TriggerSource::TransferRejected { transfer_id: 0 },
            }
            .into(),
        );
    });
}

#[test]
fn restore_after_rejection_invalid_prev_status_fails() {
    new_test_ext().execute_with(|| {
        let manufacturer = 1;

        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(manufacturer),
            b"Aspirin".to_vec(), b"Bayer Aspirin".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-12345-678-90".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(manufacturer),
            0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
        ));
        assert_ok!(PharmaProduct::mark_in_transit(0, 0));

        // Trying to restore to Recalled is invalid — you can't have transferred a recalled batch
        assert_noop!(
            PharmaProduct::restore_after_rejection(0, BatchStatus::Recalled, 0),
            Error::<Test>::InvalidBatchStatus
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

// ===== STATE MACHINE TESTS =====
// These tests verify the transition matrix independently from extrinsic auth.

/// Helper: register a product and batch, returns batch_id 0.
fn setup_batch(manufacturer: u64) {
    assert_ok!(PharmaProduct::register_product(
        RuntimeOrigin::signed(manufacturer),
        b"Aspirin".to_vec(), b"Bayer".to_vec(), b"Tablet".to_vec(),
        b"500mg".to_vec(), b"NDC-SM-001".to_vec(), 20, 80,
    ));
    assert_ok!(PharmaProduct::create_batch(
        RuntimeOrigin::signed(manufacturer),
        0, 500_000, 2_000_000, 5000, b"Facility A".to_vec(),
    ));
}

#[test]
fn terminal_states_block_all_transitions() {
    // Recalled, Expired, Dispensed must accept no further transitions.
    let terminals = [BatchStatus::Recalled, BatchStatus::Expired, BatchStatus::Dispensed];
    let all_targets = [
        BatchStatus::Active, BatchStatus::InTransit, BatchStatus::Quarantined,
        BatchStatus::Recalled, BatchStatus::Expired, BatchStatus::Dispensed,
    ];
    for from in &terminals {
        for to in &all_targets {
            assert!(
                !PharmaProduct::is_valid_transition(from, to),
                "Terminal {:?} should not transition to {:?}", from, to
            );
        }
    }
}

#[test]
fn intransit_blocked_via_direct_extrinsic() {
    // Active → InTransit must be blocked by this extrinsic (custody-transfer owns it).
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(1),
                0,
                BatchStatus::InTransit,
            ),
            Error::<Test>::InvalidStatusTransition
        );
    });
}

#[test]
fn custodian_cannot_release_quarantine() {
    // Quarantined → Active requires a regulator; custodian must be rejected.
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Quarantined,
        ));
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(1), // custodian, not regulator
                0,
                BatchStatus::Active,
            ),
            Error::<Test>::NotAuthorizedForTransition
        );
    });
}

#[test]
fn regulator_can_recall_from_quarantine() {
    new_test_ext().execute_with(|| {
        let regulator = 4;
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Quarantined,
        ));
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(regulator), 0, BatchStatus::Recalled,
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
    });
}

#[test]
fn recalled_batch_is_terminal() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Recalled,
        ));
        // No transition out of Recalled — not even regulator can undo it
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(4), 0, BatchStatus::Active,
            ),
            Error::<Test>::InvalidStatusTransition
        );
        assert_noop!(
            PharmaProduct::update_batch_status(
                RuntimeOrigin::signed(4), 0, BatchStatus::Quarantined,
            ),
            Error::<Test>::InvalidStatusTransition
        );
    });
}

#[test]
fn active_to_expired_allowed_by_custodian() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Expired,
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Expired);
    });
}

// ===== FLAG BATCH FOR INSPECTION TESTS =====

#[test]
fn flag_batch_for_inspection_works() {
    new_test_ext().execute_with(|| {
        let regulator = 4; // account 4 → org_id 3 (FDA, Regulator)
        setup_batch(1);

        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(regulator),
            0,
            b"Suspected contamination during transit".to_vec(),
        ));

        // Batch must now be Quarantined
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);

        // The semantic event must be the last one emitted and must carry the reason
        System::assert_last_event(
            Event::BatchFlaggedForInspection {
                batch_id: 0,
                flagged_by: regulator,
                regulator_org_id: 3,
                reason: b"Suspected contamination during transit"
                    .to_vec()
                    .try_into()
                    .unwrap(),
            }
            .into(),
        );
    });
}

#[test]
fn flag_batch_for_inspection_emits_status_update_event() {
    // Both BatchStatusUpdated and BatchFlaggedForInspection must be emitted.
    // BatchStatusUpdated fires first (generic), then the semantic event.
    new_test_ext().execute_with(|| {
        setup_batch(1);
        System::reset_events();

        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4),
            0,
            b"Routine inspection".to_vec(),
        ));

        let events = System::events();
        assert_eq!(events.len(), 2, "Expected exactly two events");

        // First event: generic status update
        assert!(matches!(
            events[0].event,
            RuntimeEvent::PharmaProduct(Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Active,
                new_status: BatchStatus::Quarantined,
                ..
            })
        ));

        // Second event: semantic inspection event
        assert!(matches!(
            events[1].event,
            RuntimeEvent::PharmaProduct(Event::BatchFlaggedForInspection {
                batch_id: 0,
                regulator_org_id: 3,
                ..
            })
        ));
    });
}

#[test]
fn flag_intransit_batch_for_inspection_works() {
    // A regulator must be able to quarantine a batch mid-transfer.
    // This models the case where a problem is discovered while goods are moving.
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // Simulate a transfer being in-flight
        assert_ok!(PharmaProduct::mark_in_transit(0, 42));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::InTransit);

        // Regulator can still quarantine
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4),
            0,
            b"Cold chain breach reported by carrier".to_vec(),
        ));

        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);
    });
}

#[test]
fn flag_batch_for_inspection_non_regulator_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // Custodian (manufacturer) cannot call this
        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(1), // manufacturer
                0,
                b"I want to quarantine my own batch".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );

        // Distributor cannot call this either
        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(2), // distributor
                0,
                b"reason".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );
    });
}

#[test]
fn flag_batch_for_inspection_unregistered_account_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // Account 99 has no org registration at all
        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(99),
                0,
                b"reason".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );
    });
}

#[test]
fn flag_already_quarantined_batch_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // First quarantine succeeds
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4),
            0,
            b"First flag".to_vec(),
        ));

        // Second flag on already-Quarantined batch must fail —
        // Quarantined is not a valid source for this transition
        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(4),
                0,
                b"Second flag".to_vec(),
            ),
            Error::<Test>::InvalidStatusTransition
        );
    });
}

#[test]
fn flag_recalled_batch_fails() {
    // Recalled is terminal — a regulator must not be able to quarantine it.
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Recalled,
        ));

        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(4),
                0,
                b"Too late".to_vec(),
            ),
            Error::<Test>::InvalidStatusTransition
        );
    });
}

#[test]
fn flag_batch_for_inspection_reason_too_long_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        let long_reason = vec![b'x'; 257]; // one byte over the 256 limit

        assert_noop!(
            PharmaProduct::flag_batch_for_inspection(
                RuntimeOrigin::signed(4),
                0,
                long_reason,
            ),
            Error::<Test>::ReasonTooLong
        );

        // Batch status must be unchanged
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);
    });
}

// ===== RELEASE QUARANTINE TESTS =====

#[test]
fn release_quarantine_works() {
    new_test_ext().execute_with(|| {
        let regulator = 4;
        setup_batch(1);

        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(regulator),
            0,
            b"Suspected issue".to_vec(),
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);

        assert_ok!(PharmaProduct::release_quarantine(
            RuntimeOrigin::signed(regulator),
            0,
            b"Lab tests clear. No contamination found. Safe to release.".to_vec(),
        ));

        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);

        // Semantic release event must be the last event
        System::assert_last_event(
            Event::QuarantineReleased {
                batch_id: 0,
                released_by: regulator,
                regulator_org_id: 3,
                notes: b"Lab tests clear. No contamination found. Safe to release."
                    .to_vec()
                    .try_into()
                    .unwrap(),
            }
            .into(),
        );
    });
}

#[test]
fn release_quarantine_emits_status_update_event() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4), 0, b"reason".to_vec(),
        ));
        System::reset_events();

        assert_ok!(PharmaProduct::release_quarantine(
            RuntimeOrigin::signed(4), 0, b"cleared".to_vec(),
        ));

        let events = System::events();
        assert_eq!(events.len(), 2, "Expected exactly two events");

        assert!(matches!(
            events[0].event,
            RuntimeEvent::PharmaProduct(Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Quarantined,
                new_status: BatchStatus::Active,
                ..
            })
        ));

        assert!(matches!(
            events[1].event,
            RuntimeEvent::PharmaProduct(Event::QuarantineReleased {
                batch_id: 0,
                regulator_org_id: 3,
                ..
            })
        ));
    });
}

#[test]
fn release_quarantine_custodian_unchanged() {
    // After quarantine and release, the batch must still belong to the
    // same custodian — the regulator does not take physical custody.
    new_test_ext().execute_with(|| {
        setup_batch(1); // manufacturer (org_id 0) is custodian

        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4), 0, b"reason".to_vec(),
        ));
        assert_ok!(PharmaProduct::release_quarantine(
            RuntimeOrigin::signed(4), 0, b"cleared".to_vec(),
        ));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.current_custodian_org_id, 0); // still manufacturer
        assert_eq!(batch.status, BatchStatus::Active);
    });
}

#[test]
fn release_quarantine_non_regulator_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4), 0, b"reason".to_vec(),
        ));

        // Custodian (manufacturer) cannot release quarantine
        assert_noop!(
            PharmaProduct::release_quarantine(
                RuntimeOrigin::signed(1),
                0,
                b"I want my batch back".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );

        // Pharmacy cannot release either
        assert_noop!(
            PharmaProduct::release_quarantine(
                RuntimeOrigin::signed(3),
                0,
                b"notes".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );
    });
}

#[test]
fn release_non_quarantined_batch_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // Batch is Active — not quarantined
        assert_noop!(
            PharmaProduct::release_quarantine(
                RuntimeOrigin::signed(4),
                0,
                b"notes".to_vec(),
            ),
            Error::<Test>::BatchNotQuarantined
        );
    });
}

#[test]
fn release_recalled_batch_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Recalled,
        ));

        // Recalled is terminal — release_quarantine must reject it with BatchNotQuarantined
        assert_noop!(
            PharmaProduct::release_quarantine(
                RuntimeOrigin::signed(4),
                0,
                b"notes".to_vec(),
            ),
            Error::<Test>::BatchNotQuarantined
        );
    });
}

#[test]
fn release_quarantine_notes_too_long_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1);
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4), 0, b"reason".to_vec(),
        ));

        let long_notes = vec![b'n'; 257]; // one byte over the 256 limit

        assert_noop!(
            PharmaProduct::release_quarantine(
                RuntimeOrigin::signed(4),
                0,
                long_notes,
            ),
            Error::<Test>::ReasonTooLong
        );

        // Batch must still be Quarantined — the failed call must not mutate state
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);
    });
}

#[test]
fn full_quarantine_cycle_works() {
    // End-to-end: active → quarantined → active, verifying every state along the way.
    // This is the happy path a regulator would follow for a routine inspection.
    new_test_ext().execute_with(|| {
        let manufacturer = 1;
        let regulator = 4;

        setup_batch(manufacturer);
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);

        // Regulator flags for inspection
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(regulator),
            0,
            b"Scheduled NAFDAC random inspection".to_vec(),
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);

        // No one else can transfer or operate on the batch while quarantined
        // (transfer check is custody-transfer's job, but we verify status is blocking)
        assert_eq!(PharmaProduct::is_batch_active(0), false);

        // Regulator clears the batch
        assert_ok!(PharmaProduct::release_quarantine(
            RuntimeOrigin::signed(regulator),
            0,
            b"All samples passed NAFDAC quality standards.".to_vec(),
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);
        assert_eq!(PharmaProduct::is_batch_active(0), true);

        // Custodian is still the manufacturer throughout
        assert_eq!(PharmaProduct::batches(0).unwrap().current_custodian_org_id, 0);
    });
}
// ===== DISPENSE UNITS TESTS =====

/// Helper: register product, create batch, transfer custody to pharmacy (account 3).
/// Returns with pharmacy (org_id 2) as custodian, batch Active with quantity 1000.
fn setup_batch_at_pharmacy() {
    setup_batch(1); // batch_id 0, quantity 5000, custodian = manufacturer (org_id 0)

    // Simulate custody chain: manufacturer → distributor → pharmacy
    assert_ok!(PharmaProduct::mark_in_transit(0, 0));
    assert_ok!(PharmaProduct::complete_transfer(0, 1, 0)); // → distributor org_id 1

    assert_ok!(PharmaProduct::mark_in_transit(0, 1));
    assert_ok!(PharmaProduct::complete_transfer(0, 2, 1)); // → pharmacy org_id 2
}

#[test]
fn dispense_units_works() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3; // account 3 → org_id 2 (CityPharmacy)

        assert_ok!(PharmaProduct::dispense_units(
            RuntimeOrigin::signed(pharmacy),
            0,   // batch_id
            200, // settle 200 units
        ));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.dispensed_quantity, 200);
        assert_eq!(batch.status, BatchStatus::Active); // not fully dispensed yet

        System::assert_last_event(
            Event::UnitsDispensed {
                batch_id: 0,
                dispensed_by: pharmacy,
                pharmacy_org_id: 2,
                quantity: 200,
                dispensed_quantity: 200,
                remaining: 4800,
            }
            .into(),
        );
    });
}

#[test]
fn dispense_units_accumulates_across_settlements() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        assert_ok!(PharmaProduct::dispense_units(RuntimeOrigin::signed(pharmacy), 0, 1000));
        assert_ok!(PharmaProduct::dispense_units(RuntimeOrigin::signed(pharmacy), 0, 2000));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.dispensed_quantity, 3000);
        assert_eq!(batch.quantity, 5000);
        assert_eq!(batch.status, BatchStatus::Active);
    });
}

#[test]
fn dispense_units_full_quantity_auto_closes_batch() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        // Dispense all 5000 units in one settlement
        assert_ok!(PharmaProduct::dispense_units(
            RuntimeOrigin::signed(pharmacy),
            0,
            5000,
        ));

        let batch = PharmaProduct::batches(0).unwrap();
        assert_eq!(batch.dispensed_quantity, 5000);
        assert_eq!(batch.status, BatchStatus::Dispensed);

        // Last event must be UnitsDispensed with remaining = 0
        System::assert_last_event(
            Event::UnitsDispensed {
                batch_id: 0,
                dispensed_by: pharmacy,
                pharmacy_org_id: 2,
                quantity: 5000,
                dispensed_quantity: 5000,
                remaining: 0,
            }
            .into(),
        );
    });
}

#[test]
fn dispense_units_full_quantity_emits_status_update_event() {
    // When fully dispensed, both BatchStatusUpdated and UnitsDispensed must fire.
    // BatchStatusUpdated fires first, then UnitsDispensed.
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        System::reset_events();

        assert_ok!(PharmaProduct::dispense_units(
            RuntimeOrigin::signed(3),
            0,
            5000,
        ));

        let events = System::events();
        assert_eq!(events.len(), 2, "Expected exactly two events on full dispense");

        assert!(matches!(
            events[0].event,
            RuntimeEvent::PharmaProduct(Event::BatchStatusUpdated {
                batch_id: 0,
                old_status: BatchStatus::Active,
                new_status: BatchStatus::Dispensed,
                ..
            })
        ));

        assert!(matches!(
            events[1].event,
            RuntimeEvent::PharmaProduct(Event::UnitsDispensed {
                batch_id: 0,
                remaining: 0,
                ..
            })
        ));
    });
}

#[test]
fn dispense_units_partial_emits_only_dispensed_event() {
    // Partial settlement must emit only UnitsDispensed — no status update.
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        System::reset_events();

        assert_ok!(PharmaProduct::dispense_units(
            RuntimeOrigin::signed(3),
            0,
            100,
        ));

        let events = System::events();
        assert_eq!(events.len(), 1, "Partial dispense must emit only one event");

        assert!(matches!(
            events[0].event,
            RuntimeEvent::PharmaProduct(Event::UnitsDispensed { .. })
        ));
    });
}

#[test]
fn dispense_units_exceeds_quantity_fails() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        // Try to settle more than the total batch quantity
        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(pharmacy),
                0,
                5001, // one over the limit
            ),
            Error::<Test>::QuantityExceedsAvailable
        );

        // dispensed_quantity must be unchanged
        assert_eq!(PharmaProduct::batches(0).unwrap().dispensed_quantity, 0);
    });
}

#[test]
fn dispense_units_cumulative_overflow_fails() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        assert_ok!(PharmaProduct::dispense_units(RuntimeOrigin::signed(pharmacy), 0, 4000));

        // This second settlement would push the total to 5001
        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(pharmacy),
                0,
                1001,
            ),
            Error::<Test>::QuantityExceedsAvailable
        );

        // State must be unchanged from the first successful settlement
        assert_eq!(PharmaProduct::batches(0).unwrap().dispensed_quantity, 4000);
    });
}

#[test]
fn dispense_units_not_a_pharmacy_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1); // batch stays with manufacturer
        let manufacturer = 1;

        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(manufacturer),
                0,
                100,
            ),
            Error::<Test>::NotAPharmacy
        );
    });
}

#[test]
fn dispense_units_not_custodian_fails() {
    new_test_ext().execute_with(|| {
        // Batch is with manufacturer, not the pharmacy
        setup_batch(1);
        let pharmacy = 3; // is a pharmacy, but not the custodian

        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(pharmacy),
                0,
                100,
            ),
            Error::<Test>::NotCustodian
        );
    });
}

#[test]
fn dispense_units_batch_not_active_fails() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        // Quarantine the batch first
        assert_ok!(PharmaProduct::flag_batch_for_inspection(
            RuntimeOrigin::signed(4),
            0,
            b"Random inspection".to_vec(),
        ));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Quarantined);

        // Pharmacy cannot dispense while quarantined
        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(pharmacy),
                0,
                100,
            ),
            Error::<Test>::InvalidBatchStatus
        );
    });
}

#[test]
fn dispense_units_on_dispensed_batch_fails() {
    // Once fully dispensed, the batch is terminal — no further settlements allowed.
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();
        let pharmacy = 3;

        assert_ok!(PharmaProduct::dispense_units(RuntimeOrigin::signed(pharmacy), 0, 5000));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Dispensed);

        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(pharmacy),
                0,
                1,
            ),
            Error::<Test>::InvalidBatchStatus
        );
    });
}

#[test]
fn dispense_units_batch_not_found_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(3),
                999, // non-existent batch
                100,
            ),
            Error::<Test>::BatchNotFound
        );
    });
}

// ===== EXPIRY TESTS =====
// MockTime defaults to 1_000_000. Batches use manufacturing_date=500_000,
// expiration_date=2_000_000. Advancing MockTime past 2_000_000 simulates expiry.

#[test]
fn transfer_expired_batch_fails() {
    new_test_ext().execute_with(|| {
        setup_batch(1); // expiration_date = 2_000_000

        // Advance clock past expiry
        crate::mock::MockTime::set(2_000_001);

        assert_noop!(
            PharmaProduct::mark_in_transit(0, 42),
            Error::<Test>::BatchExpired
        );

        // Status must be unchanged — expiry check fires before status check
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);
    });
}

#[test]
fn dispense_expired_batch_fails() {
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();

        crate::mock::MockTime::set(2_000_001);

        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(3),
                0,
                100,
            ),
            Error::<Test>::BatchExpired
        );

        assert_eq!(PharmaProduct::batches(0).unwrap().dispensed_quantity, 0);
    });
}

#[test]
fn transfer_before_expiry_works() {
    // Verify the expiry check does not fire on a valid batch.
    new_test_ext().execute_with(|| {
        setup_batch(1);

        // Clock at 1_999_999 — one second before expiry
        crate::mock::MockTime::set(1_999_999);

        assert_ok!(PharmaProduct::mark_in_transit(0, 0));
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::InTransit);
    });
}

#[test]
fn dispense_at_expiry_boundary_fails() {
    // Clock exactly at expiration_date — the check is strict less-than,
    // so this must fail (expired at, not before).
    new_test_ext().execute_with(|| {
        setup_batch_at_pharmacy();

        crate::mock::MockTime::set(2_000_000); // == expiration_date

        assert_noop!(
            PharmaProduct::dispense_units(
                RuntimeOrigin::signed(3),
                0,
                100,
            ),
            Error::<Test>::BatchExpired
        );
    });
}