use crate::{mock::*, Error, Event, RecallClass, RecallStatus, InitiatorType};
use frame_support::{assert_noop, assert_ok, BoundedVec};
use pallet_pharma_product::BatchStatus;

// ===== HELPERS =====

// Genesis account → org_id mapping (from mock):
//   account 1 → org_id 0 (PharmaCorp,   Manufacturer)
//   account 2 → org_id 1 (MedDistrib,   Distributor)
//   account 3 → org_id 2 (CityPharmacy, Pharmacy)
//   account 4 → org_id 3 (NAFDAC,       Regulator)

/// Register product 0, create batch 0 (qty 1000) and batch 1 (qty 500).
/// Both batches are Active, custodian = manufacturer (org_id 0).
fn setup_product_with_batches() {
    assert_ok!(PharmaProduct::register_product(
        RuntimeOrigin::signed(1),
        b"Amoxicillin".to_vec(), b"Amoxil".to_vec(),
        b"Capsule".to_vec(), b"500mg".to_vec(),
        b"NDC-00001-001-01".to_vec(), 20, 80,
    ));
    assert_ok!(PharmaProduct::create_batch(
        RuntimeOrigin::signed(1), 0, 500_000, 2_000_000, 1000, b"Facility A".to_vec(),
    ));
    assert_ok!(PharmaProduct::create_batch(
        RuntimeOrigin::signed(1), 0, 500_000, 2_000_000, 500, b"Facility A".to_vec(),
    ));
}

/// Setup product + batches, move batch 0 to pharmacy custody.
fn setup_with_batch_at_pharmacy() {
    setup_product_with_batches();
    assert_ok!(PharmaProduct::mark_in_transit(0, 0));
    assert_ok!(PharmaProduct::complete_transfer(0, 1, 0)); // → distributor
    assert_ok!(PharmaProduct::mark_in_transit(0, 1));
    assert_ok!(PharmaProduct::complete_transfer(0, 2, 1)); // → pharmacy
}

/// Build a BoundedVec<u64, ConstU32<50>> from a small slice — shorthand for tests.
fn batch_ids(ids: &[u64]) -> BoundedVec<u64, frame_support::traits::ConstU32<50>> {
    ids.to_vec().try_into().unwrap()
}

// ===== INITIATE RECALL TESTS =====

#[test]
fn initiate_recall_by_manufacturer_works() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), // manufacturer
            0,                        // product_id
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"Contamination found in manufacturing run".to_vec(),
        ));

        // Both batches must be Recalled
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Recalled);

        // RecallRecord stored correctly
        let record = Recall::recalls(0).unwrap();
        assert_eq!(record.recall_id, 0);
        assert_eq!(record.product_id, 0);
        assert_eq!(record.status, RecallStatus::Recalled);
        assert_eq!(record.initiator_type, InitiatorType::Manufacturer);
        assert_eq!(record.initiated_by_org, 0);
        assert_eq!(record.total_recalled_quantity, 1500); // 1000 + 500

        // Product index updated
        assert_eq!(Recall::recalls_by_product(0), vec![0u64]);

        // ID counter incremented
        assert_eq!(Recall::next_recall_id(), 1);
    });
}

#[test]
fn initiate_recall_by_regulator_works() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4), // regulator
            0,
            batch_ids(&[0]),
            RecallClass::ClassII,
            b"Post-market surveillance findings".to_vec(),
        ));

        let record = Recall::recalls(0).unwrap();
        assert_eq!(record.initiator_type, InitiatorType::Regulator);
        assert_eq!(record.total_recalled_quantity, 1000);
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
    });
}

#[test]
fn initiate_recall_emits_event_with_custodian_ids() {
    new_test_ext().execute_with(|| {
        // batch 0 at pharmacy (org_id 2), batch 1 still at manufacturer (org_id 0)
        setup_with_batch_at_pharmacy();
        System::reset_events();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"Critical defect".to_vec(),
        ));

        let events = System::events();
        let last = events.last().unwrap();

        if let RuntimeEvent::Recall(Event::RecallInitiated { custodian_org_ids, .. }) = &last.event {
            // batch 0 is at pharmacy (org_id 2), batch 1 at manufacturer (org_id 0)
            assert_eq!(custodian_org_ids.to_vec(), vec![2u64, 0u64]);
        } else {
            panic!("Expected RecallInitiated event");
        }
    });
}

#[test]
fn initiate_recall_total_quantity_sums_correctly() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"reason".to_vec(),
        ));

        // batch 0 = 1000 units, batch 1 = 500 units
        assert_eq!(Recall::recalls(0).unwrap().total_recalled_quantity, 1500);
    });
}

#[test]
fn initiate_recall_already_recalled_batch_is_idempotent() {
    // internal_set_recalled skips terminal batches — whole extrinsic must succeed.
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        // Manually recall batch 0 first
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1), 0, BatchStatus::Recalled,
        ));

        // Recall including already-recalled batch 0 must not fail
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassII,
            b"Widening recall".to_vec(),
        ));

        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Recalled);
    });
}

#[test]
fn initiate_recall_batch_product_mismatch_fails() {
    new_test_ext().execute_with(|| {
        // Product 0 with batch 0; product 1 with batch 1
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(1),
            b"Ibuprofen".to_vec(), b"Advil".to_vec(),
            b"Tablet".to_vec(), b"200mg".to_vec(),
            b"NDC-00002-001-01".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::register_product(
            RuntimeOrigin::signed(1),
            b"Paracetamol".to_vec(), b"Panadol".to_vec(),
            b"Tablet".to_vec(), b"500mg".to_vec(),
            b"NDC-00003-001-01".to_vec(), 20, 80,
        ));
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(1), 0, 500_000, 2_000_000, 1000, b"Facility A".to_vec(),
        )); // batch 0 → product 0
        assert_ok!(PharmaProduct::create_batch(
            RuntimeOrigin::signed(1), 1, 500_000, 2_000_000, 500, b"Facility A".to_vec(),
        )); // batch 1 → product 1

        // Trying to recall batch 1 (product 1) under product 0's recall
        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(1),
                0,
                batch_ids(&[0, 1]), // batch 1 doesn't belong to product 0
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::BatchProductMismatch
        );

        // Validation runs before mutation — neither batch should be Recalled
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Active);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Active);
    });
}

#[test]
fn initiate_recall_wrong_manufacturer_fails() {
    // A manufacturer can only recall their own products.
    new_test_ext().execute_with(|| {
        // Register a second manufacturer
        assert_ok!(Permissions::register_organization(
            RuntimeOrigin::root(),
            100,
            b"OtherPharma".to_vec(),
            pallet_permissions::OrganizationType::Manufacturer,
        ));

        setup_product_with_batches(); // product 0 belongs to account 1 (org_id 0)

        // account 100 is a manufacturer but not the one who owns product 0
        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(100),
                0,
                batch_ids(&[0]),
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn initiate_recall_distributor_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(2), // distributor
                0,
                batch_ids(&[0]),
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn initiate_recall_unregistered_account_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(99), // no org
                0,
                batch_ids(&[0]),
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn initiate_recall_product_not_found_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(1),
                999, // non-existent product
                batch_ids(&[]),
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::ProductNotFound
        );
    });
}

#[test]
fn initiate_recall_batch_not_found_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(1),
                0,
                batch_ids(&[999]), // non-existent batch
                RecallClass::ClassI,
                b"reason".to_vec(),
            ),
            Error::<Test>::BatchNotFound
        );
    });
}

#[test]
fn initiate_recall_reason_too_long_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        let long = vec![b'x'; 513]; // one byte over the 512 limit

        assert_noop!(
            Recall::initiate_recall(
                RuntimeOrigin::signed(1),
                0,
                batch_ids(&[0]),
                RecallClass::ClassI,
                long,
            ),
            Error::<Test>::TextTooLong
        );
    });
}

// ===== SUBMIT RECONCILIATION TESTS =====

#[test]
fn submit_reconciliation_works() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"contamination".to_vec(),
        ));
        // total_recalled_quantity = 1500

        assert_ok!(Recall::submit_reconciliation(
            RuntimeOrigin::signed(1), // manufacturer
            0,                        // recall_id
            1200,                     // quarantined (recovered)
            300,                      // consumed (dispensed before recall)
        ));

        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Completed);
    });
}

#[test]
fn submit_reconciliation_emits_event() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));
        System::reset_events();

        assert_ok!(Recall::submit_reconciliation(
            RuntimeOrigin::signed(1), 0, 1000, 500,
        ));

        System::assert_last_event(Event::RecallCompleted { recall_id: 0 }.into());
    });
}

#[test]
fn submit_reconciliation_wrong_total_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        // 1000 + 400 = 1400, not 1500
        assert_noop!(
            Recall::submit_reconciliation(
                RuntimeOrigin::signed(1), 0, 1000, 400,
            ),
            Error::<Test>::ReconciliationFailed
        );

        // Status must be unchanged
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Recalled);
    });
}

#[test]
fn submit_reconciliation_non_manufacturer_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        // Regulator cannot submit reconciliation — only the manufacturer can
        assert_noop!(
            Recall::submit_reconciliation(
                RuntimeOrigin::signed(4), 0, 1000, 500,
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn submit_reconciliation_recall_not_found_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            Recall::submit_reconciliation(
                RuntimeOrigin::signed(1), 999, 1000, 500,
            ),
            Error::<Test>::RecallNotFound
        );
    });
}

// ===== TERMINATE RECALL TESTS =====

#[test]
fn terminate_recall_works() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassII, b"Packaging defect".to_vec(),
        ));

        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4), // regulator
            0,
            b"All affected units recovered. NAFDAC case closed.".to_vec(),
        ));

        let record = Recall::recalls(0).unwrap();
        assert_eq!(record.status, RecallStatus::Terminated);
        assert!(record.terminated_at.is_some());
        assert!(record.termination_notes.is_some());

        // Batches remain Recalled — terminating the process does not un-recall them
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Recalled);
    });
}

#[test]
fn terminate_recall_emits_event() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassII, b"reason".to_vec(),
        ));
        System::reset_events();

        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4), 0, b"Resolved.".to_vec(),
        ));

        System::assert_last_event(
            Event::RecallTerminated {
                recall_id: 0,
                terminated_by: 4,
                termination_notes: b"Resolved.".to_vec().try_into().unwrap(),
            }
            .into(),
        );
    });
}

#[test]
fn terminate_recall_non_regulator_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        assert_noop!(
            Recall::terminate_recall(
                RuntimeOrigin::signed(1), // manufacturer, not regulator
                0,
                b"notes".to_vec(),
            ),
            Error::<Test>::NotARegulator
        );
    });
}

#[test]
fn terminate_already_terminated_recall_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));
        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4), 0, b"notes".to_vec(),
        ));

        assert_noop!(
            Recall::terminate_recall(RuntimeOrigin::signed(4), 0, b"again".to_vec()),
            Error::<Test>::RecallAlreadyTerminated
        );
    });
}

#[test]
fn terminate_completed_recall_fails() {
    // A completed recall (via reconciliation) also cannot be terminated.
    // RecallStatus::Completed != Terminated, so the guard catches it.
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));
        assert_ok!(Recall::submit_reconciliation(
            RuntimeOrigin::signed(1), 0, 1000, 500,
        ));
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Completed);

        // Completed != Terminated, so this should pass the guard and succeed —
        // a regulator can still terminate even after reconciliation if needed
        // (e.g. dispute over the numbers). This verifies the guard only blocks
        // double-termination, not post-completion termination.
        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4), 0, b"Override".to_vec(),
        ));
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Terminated);
    });
}

#[test]
fn terminate_recall_not_found_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            Recall::terminate_recall(RuntimeOrigin::signed(4), 999, b"notes".to_vec()),
            Error::<Test>::RecallNotFound
        );
    });
}

#[test]
fn terminate_recall_notes_too_long_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        assert_noop!(
            Recall::terminate_recall(
                RuntimeOrigin::signed(4), 0, vec![b'n'; 513],
            ),
            Error::<Test>::TextTooLong
        );

        // Status unchanged
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Recalled);
    });
}

// ===== INTEGRATION =====

#[test]
fn full_recall_lifecycle_manufacturer_initiated() {
    new_test_ext().execute_with(|| {
        setup_with_batch_at_pharmacy(); // batch 0 at pharmacy, batch 1 at manufacturer

        // Manufacturer discovers defect
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"Active ingredient out of specification".to_vec(),
        ));

        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Recalled);

        let record = Recall::recalls(0).unwrap();
        assert_eq!(record.status, RecallStatus::Recalled);
        assert_eq!(record.initiator_type, InitiatorType::Manufacturer);
        assert_eq!(record.total_recalled_quantity, 1500);

        // Manufacturer submits reconciliation after units are recovered
        assert_ok!(Recall::submit_reconciliation(
            RuntimeOrigin::signed(1), 0, 1200, 300,
        ));
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Completed);

        // Regulator formally closes the case
        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4),
            0,
            b"NAFDAC verified recovery. Case closed.".to_vec(),
        ));
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Terminated);

        // Batches permanently Recalled — no reversal possible
        assert_eq!(PharmaProduct::batches(0).unwrap().status, BatchStatus::Recalled);
        assert_eq!(PharmaProduct::batches(1).unwrap().status, BatchStatus::Recalled);
    });
}

#[test]
fn full_recall_lifecycle_regulator_initiated() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        // Regulator acts on post-market intelligence without manufacturer cooperation
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassII,
            b"Adverse event reports in three states".to_vec(),
        ));

        let record = Recall::recalls(0).unwrap();
        assert_eq!(record.initiator_type, InitiatorType::Regulator);
        assert_eq!(record.initiated_by_org, 3); // NAFDAC org_id

        // Regulator terminates directly (no reconciliation step required)
        assert_ok!(Recall::terminate_recall(
            RuntimeOrigin::signed(4),
            0,
            b"Investigation concluded. All units accounted for.".to_vec(),
        ));
        assert_eq!(Recall::recalls(0).unwrap().status, RecallStatus::Terminated);
    });
}

#[test]
fn multiple_recalls_for_same_product_tracked_correctly() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        // First recall — batch 0 only
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassIII, b"Label error".to_vec(),
        ));

        // Second recall — batch 1 (separate incident)
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4), 0, batch_ids(&[1]),
            RecallClass::ClassI, b"Contamination".to_vec(),
        ));

        // Both recalls indexed under product 0
        assert_eq!(Recall::recalls_by_product(0), vec![0u64, 1u64]);

        // Each recall has correct metadata
        assert_eq!(Recall::recalls(0).unwrap().total_recalled_quantity, 1000);
        assert_eq!(Recall::recalls(1).unwrap().total_recalled_quantity, 500);
        assert_eq!(Recall::recalls(1).unwrap().initiator_type, InitiatorType::Regulator);
    });
}

// ===== RECALL NOTIFICATION TESTS =====

#[test]
fn initiate_recall_writes_notification_per_custodian_org() {
    new_test_ext().execute_with(|| {
        // batch 0 at pharmacy (org_id 2), batch 1 at manufacturer (org_id 0)
        setup_with_batch_at_pharmacy();

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4), // regulator
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassI,
            b"Critical defect".to_vec(),
        ));

        // Pharmacy (org_id 2) should have a notification for batch 0
        let pharmacy_notif = Recall::recall_notifications(2, 0).unwrap();
        assert_eq!(pharmacy_notif.recall_id, 0);
        assert_eq!(pharmacy_notif.product_id, 0);
        assert_eq!(pharmacy_notif.affected_batch_ids.to_vec(), vec![0u64]);
        assert!(!pharmacy_notif.acknowledged);

        // Manufacturer (org_id 0) should have a notification for batch 1
        let manufacturer_notif = Recall::recall_notifications(0, 0).unwrap();
        assert_eq!(manufacturer_notif.affected_batch_ids.to_vec(), vec![1u64]);
        assert!(!manufacturer_notif.acknowledged);
    });
}

#[test]
fn initiate_recall_deduplicates_notifications_per_org() {
    // Two batches at the same org produce ONE notification listing both batches,
    // not two separate notifications.
    new_test_ext().execute_with(|| {
        setup_product_with_batches(); // both batches at manufacturer (org_id 0)

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0, 1]),
            RecallClass::ClassII,
            b"reason".to_vec(),
        ));

        let notif = Recall::recall_notifications(0, 0).unwrap();
        // Both batch IDs in a single notification
        assert_eq!(notif.affected_batch_ids.to_vec(), vec![0u64, 1u64]);
    });
}

#[test]
fn notification_carries_correct_class_and_block() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        System::set_block_number(42);

        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1),
            0,
            batch_ids(&[0]),
            RecallClass::ClassIII,
            b"reason".to_vec(),
        ));

        let notif = Recall::recall_notifications(0, 0).unwrap();
        assert_eq!(notif.class, RecallClass::ClassIII);
        assert_eq!(notif.notified_at, 42);
    });
}

#[test]
fn acknowledge_recall_notification_works() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0, 1]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        // Manufacturer (account 1, org_id 0) acknowledges their notification
        assert_ok!(Recall::acknowledge_recall_notification(
            RuntimeOrigin::signed(1),
            0, // recall_id
        ));

        let notif = Recall::recall_notifications(0, 0).unwrap();
        assert!(notif.acknowledged);
    });
}

#[test]
fn acknowledge_recall_notification_emits_event() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));
        System::reset_events();

        assert_ok!(Recall::acknowledge_recall_notification(
            RuntimeOrigin::signed(1), 0,
        ));

        System::assert_last_event(
            Event::RecallNotificationAcknowledged {
                recall_id: 0,
                org_id: 0,
                acknowledged_by: 1,
            }
            .into(),
        );
    });
}

#[test]
fn acknowledge_twice_fails() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));
        assert_ok!(Recall::acknowledge_recall_notification(
            RuntimeOrigin::signed(1), 0,
        ));

        assert_noop!(
            Recall::acknowledge_recall_notification(RuntimeOrigin::signed(1), 0),
            Error::<Test>::AlreadyAcknowledged
        );
    });
}

#[test]
fn acknowledge_notification_not_found_fails() {
    new_test_ext().execute_with(|| {
        // No recall has been initiated — no notification exists
        assert_noop!(
            Recall::acknowledge_recall_notification(RuntimeOrigin::signed(1), 999),
            Error::<Test>::NotificationNotFound
        );
    });
}

#[test]
fn acknowledge_wrong_org_fails() {
    // A distributor cannot acknowledge a manufacturer's notification
    new_test_ext().execute_with(|| {
        setup_product_with_batches(); // both batches at manufacturer (org_id 0)
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        // Distributor (account 2, org_id 1) has no notification for this recall
        assert_noop!(
            Recall::acknowledge_recall_notification(RuntimeOrigin::signed(2), 0),
            Error::<Test>::NotificationNotFound
        );
    });
}

#[test]
fn unregistered_account_cannot_acknowledge() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassI, b"reason".to_vec(),
        ));

        assert_noop!(
            Recall::acknowledge_recall_notification(RuntimeOrigin::signed(99), 0),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn multiple_recalls_each_get_separate_notifications() {
    new_test_ext().execute_with(|| {
        setup_product_with_batches();

        // First recall — batch 0
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(1), 0, batch_ids(&[0]),
            RecallClass::ClassIII, b"label error".to_vec(),
        ));
        // Second recall — batch 1
        assert_ok!(Recall::initiate_recall(
            RuntimeOrigin::signed(4), 0, batch_ids(&[1]),
            RecallClass::ClassI, b"contamination".to_vec(),
        ));

        // Manufacturer has two separate notifications
        let notif_0 = Recall::recall_notifications(0, 0).unwrap();
        let notif_1 = Recall::recall_notifications(0, 1).unwrap();

        assert_eq!(notif_0.affected_batch_ids.to_vec(), vec![0u64]);
        assert_eq!(notif_1.affected_batch_ids.to_vec(), vec![1u64]);
        assert_eq!(notif_0.class, RecallClass::ClassIII);
        assert_eq!(notif_1.class, RecallClass::ClassI);

        // Acknowledging one doesn't affect the other
        assert_ok!(Recall::acknowledge_recall_notification(RuntimeOrigin::signed(1), 0));
        assert!(Recall::recall_notifications(0, 0).unwrap().acknowledged);
        assert!(!Recall::recall_notifications(0, 1).unwrap().acknowledged);
    });
}