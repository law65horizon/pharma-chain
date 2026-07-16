use crate::{mock::*, Error, Event};
use crate::pallet::ComplianceFlag;
use frame_support::{assert_noop, assert_ok, BoundedVec};
use sp_core::H256;

// ===================================================================
// HELPERS
// ===================================================================

/// A zero merkle root — fine for tests that don't care about the value.
fn zero_root() -> H256 {
    H256::zero()
}

/// A bounded storage URI.
fn uri(s: &[u8]) -> BoundedVec<u8, frame_support::traits::ConstU32<256>> {
    s.to_vec().try_into().unwrap()
}

/// Register a device owned by the manufacturer (account 1, org 0) and
/// register account 1 as its gateway. Returns the device_id.
fn setup_device_and_gateway(
    seed: u8,
) -> crate::pallet::DeviceIdOf {
    let (public, sig, device_id) = make_device(seed);

    assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(1)));
    assert_ok!(IotMonitoring::register_device(
        RuntimeOrigin::signed(1),
        device_id.clone(),
        public,
        sig,
    ));

    device_id
}

// ===================================================================
// DEVICE REGISTRATION
// ===================================================================

#[test]
fn register_device_works() {
    new_test_ext().execute_with(|| {
        let (public, sig, device_id) = make_device(1);

        assert_ok!(IotMonitoring::register_device(
            RuntimeOrigin::signed(1), // manufacturer account
            device_id.clone(),
            public,
            sig,
        ));

        let info = IotMonitoring::devices(&device_id).unwrap();
        assert_eq!(info.owner_org, 0); // manufacturer org_id
        assert_eq!(info.public_key, public);
        assert!(info.active);

        System::assert_last_event(
            Event::DeviceRegistered {
                device_id: device_id.clone(),
                owner_org: 0,
            }
            .into(),
        );
    });
}

#[test]
fn register_device_duplicate_fails() {
    new_test_ext().execute_with(|| {
        let (public, sig, device_id) = make_device(1);

        assert_ok!(IotMonitoring::register_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
            public,
            sig.clone(),
        ));

        // Second registration of the same device_id must fail
        assert_noop!(
            IotMonitoring::register_device(
                RuntimeOrigin::signed(1),
                device_id,
                public,
                sig,
            ),
            Error::<Test>::DeviceAlreadyRegistered
        );
    });
}

#[test]
fn register_device_bad_signature_fails() {
    new_test_ext().execute_with(|| {
        let (public, _sig, device_id) = make_device(1);
        // Sign with a different key — signature won't match public
        let (_, wrong_sig, _) = make_device(2);

        assert_noop!(
            IotMonitoring::register_device(
                RuntimeOrigin::signed(1),
                device_id,
                public,
                wrong_sig,
            ),
            Error::<Test>::InvalidSignature
        );
    });
}

#[test]
fn register_device_unregistered_caller_fails() {
    new_test_ext().execute_with(|| {
        let (public, sig, device_id) = make_device(1);

        // Account 99 has no org registration
        assert_noop!(
            IotMonitoring::register_device(
                RuntimeOrigin::signed(99),
                device_id,
                public,
                sig,
            ),
            Error::<Test>::OrganizationNotFound
        );
    });
}

// ===================================================================
// GATEWAY REGISTRATION
// ===================================================================

#[test]
fn register_gateway_works() {
    new_test_ext().execute_with(|| {
        assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(1)));

        let info = IotMonitoring::gateways(1u64).unwrap();
        assert_eq!(info.owner_org, 0);
        assert!(info.active);

        System::assert_last_event(Event::GateWayRegistered { owner_org: 0 }.into());
    });
}

#[test]
fn register_gateway_duplicate_fails() {
    new_test_ext().execute_with(|| {
        assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(1)));

        assert_noop!(
            IotMonitoring::register_gateway(RuntimeOrigin::signed(1)),
            Error::<Test>::GatewayAlreadyRegistered
        );
    });
}

#[test]
fn register_gateway_unregistered_caller_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            IotMonitoring::register_gateway(RuntimeOrigin::signed(99)),
            Error::<Test>::OrganizationNotFound
        );
    });
}

// ===================================================================
// GATEWAY SUSPEND / ACTIVATE
// ===================================================================

#[test]
fn suspend_and_activate_gateway_works() {
    new_test_ext().execute_with(|| {
        assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(1)));

        // Root suspends
        assert_ok!(IotMonitoring::suspend_gateway(RuntimeOrigin::root(), 1));
        assert!(!IotMonitoring::gateways(1u64).unwrap().active);

        System::assert_last_event(
            Event::GateWayStatusChanged { gateway: 1, active: false }.into()
        );

        // Root reactivates
        assert_ok!(IotMonitoring::activate_gateway(RuntimeOrigin::root(), 1));
        assert!(IotMonitoring::gateways(1u64).unwrap().active);

        System::assert_last_event(
            Event::GateWayStatusChanged { gateway: 1, active: true }.into()
        );
    });
}

#[test]
fn suspend_nonexistent_gateway_fails() {
    new_test_ext().execute_with(|| {
        assert_noop!(
            IotMonitoring::suspend_gateway(RuntimeOrigin::root(), 99),
            Error::<Test>::GatewayNotFound
        );
    });
}

// ===================================================================
// ANCHOR SUBMISSION — HAPPY PATH
// ===================================================================

#[test]
fn submit_anchor_works() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1; // in the past, definitely <= now + 300
        let storage_uri = uri(b"ipfs://QmTest");

        let sig = sign_anchor(
            1,
            batch_id,
            &device_id,
            &ComplianceFlag::Ok,
            zero_root(),
            from_ts,
            to_ts,
            &storage_uri,
        );

        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1), // gateway account
            batch_id,
            ComplianceFlag::Ok,
            device_id.clone(),
            zero_root(),
            from_ts,
            to_ts,
            storage_uri.to_vec(),
            sig,
        ));

        // Anchor stored
        let anchor = IotMonitoring::anchors(0).unwrap();
        assert_eq!(anchor.batch_id, batch_id);
        assert_eq!(anchor.from_ts, from_ts);
        assert_eq!(anchor.to_ts, to_ts);
        assert_eq!(anchor.compliance_flag, ComplianceFlag::Ok);
        assert_eq!(anchor.device_id, device_id);

        // Index updated
        let anchors = IotMonitoring::anchors_by_batch(batch_id);
        assert_eq!(anchors.to_vec(), vec![0u64]);

        System::assert_last_event(
            Event::AnchorSubmitted {
                anchor_id: 0,
                batch_id,
                gateway: 1,
                compliance_flag: ComplianceFlag::Ok,
            }
            .into(),
        );
    });
}

// ===================================================================
// BREACH FLAG BEHAVIOUR
// ===================================================================
// NAFDAC GDP guidelines (aligned with WHO TRS 961) require a custodian
// excursion assessment before a batch is quarantined. A single out-of-range
// reading can be a sensor malfunction, a brief door-open event, or a
// transient spike that never exceeded MKT thresholds. Auto-quarantine on
// first breach would cause unacceptable false-positive holds in practice.
//
// The chain's role on a breach anchor is:
//   1. Accept and store the anchor (audit record is preserved).
//   2. Emit AnchorSubmitted with the breach ComplianceFlag (off-chain
//      indexers, the sim service gateway, and regulators react to this).
//   3. Leave batch status unchanged — quarantine is a human decision
//      made via flag_batch_for_inspection or update_batch_status after
//      the custodian/regulator completes the excursion assessment.

#[test]
fn temp_breach_anchor_accepted_batch_status_unchanged() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let storage_uri = uri(b"ipfs://QmBreach");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::TempBreach,
            zero_root(), now - 300, now - 1, &storage_uri,
        );

        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id,
            ComplianceFlag::TempBreach,
            device_id.clone(),
            zero_root(),
            now - 300, now - 1,
            storage_uri.to_vec(),
            sig,
        ));

        // Anchor stored with breach flag
        let anchor = IotMonitoring::anchors(0).unwrap();
        assert_eq!(anchor.compliance_flag, ComplianceFlag::TempBreach);

        // Batch status must remain Active — quarantine requires human assessment
        assert_eq!(
            PharmaProduct::batches(batch_id).unwrap().status,
            pallet_pharma_product::BatchStatus::Active,
        );

        System::assert_last_event(
            Event::AnchorSubmitted {
                anchor_id: 0,
                batch_id,
                gateway: 1,
                compliance_flag: ComplianceFlag::TempBreach,
            }
            .into(),
        );
    });
}

#[test]
fn humidity_breach_anchor_accepted_batch_status_unchanged() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let storage_uri = uri(b"ipfs://QmHumidity");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::HumidityBreach,
            zero_root(), now - 200, now - 1, &storage_uri,
        );

        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id,
            ComplianceFlag::HumidityBreach,
            device_id.clone(),
            zero_root(),
            now - 200, now - 1,
            storage_uri.to_vec(),
            sig,
        ));

        assert_eq!(
            PharmaProduct::batches(batch_id).unwrap().status,
            pallet_pharma_product::BatchStatus::Active,
        );
    });
}

#[test]
fn shock_detected_anchor_accepted_batch_status_unchanged() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let storage_uri = uri(b"ipfs://QmShock");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::ShockDetected,
            zero_root(), now - 100, now - 1, &storage_uri,
        );

        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id,
            ComplianceFlag::ShockDetected,
            device_id.clone(),
            zero_root(),
            now - 100, now - 1,
            storage_uri.to_vec(),
            sig,
        ));

        assert_eq!(
            PharmaProduct::batches(batch_id).unwrap().status,
            pallet_pharma_product::BatchStatus::Active,
        );
    });
}

#[test]
fn multiple_breach_anchors_all_accepted_and_stored() {
    // Multiple breach windows from the same device are valid audit records.
    // Each must be accepted and stored; the batch stays Active throughout
    // until a human makes the quarantine decision.
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();

        let uri1 = uri(b"ipfs://QmBreachFirst");
        let sig1 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::TempBreach,
            zero_root(), now - 600, now - 300, &uri1,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::TempBreach,
            device_id.clone(), zero_root(),
            now - 600, now - 300,
            uri1.to_vec(), sig1,
        ));

        let uri2 = uri(b"ipfs://QmBreachSecond");
        let sig2 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::TempBreach,
            zero_root(), now - 300, now - 1, &uri2,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::TempBreach,
            device_id.clone(), zero_root(),
            now - 300, now - 1,
            uri2.to_vec(), sig2,
        ));

        // Both anchor records in storage
        assert_eq!(IotMonitoring::anchors_by_batch(batch_id).len(), 2);

        // Batch still Active — awaiting human excursion assessment
        assert_eq!(
            PharmaProduct::batches(batch_id).unwrap().status,
            pallet_pharma_product::BatchStatus::Active,
        );
    });
}

#[test]
fn anchor_rejected_for_quarantined_batch() {
    // Once a custodian or regulator has quarantined a batch (after assessing
    // the breach), the pallet's existing gate rejects further anchor submissions.
    // A quarantined batch is under regulatory hold — monitoring stops.
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        // Custodian manually quarantines after reviewing the breach evidence
        assert_ok!(PharmaProduct::update_batch_status(
            RuntimeOrigin::signed(1),
            batch_id,
            pallet_pharma_product::BatchStatus::Quarantined,
        ));

        let now = MockTime::get();
        let storage_uri = uri(b"ipfs://QmAfterQuarantine");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::TempBreach,
            zero_root(), now - 100, now - 1, &storage_uri,
        );

        // Further anchors must be rejected — monitoring has no business continuing
        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id, ComplianceFlag::TempBreach,
                device_id, zero_root(),
                now - 100, now - 1,
                storage_uri.to_vec(), sig,
            ),
            Error::<Test>::BatchNotActiveOrWrongCustodian
        );
    });
}

// ===================================================================
// ANCHOR SUBMISSION — FAILURES
// ===================================================================

#[test]
fn submit_anchor_bad_signature_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");

        // Sign with seed 2 (wrong key — device was registered with seed 1)
        let wrong_sig = sign_anchor(
            2, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                wrong_sig,
            ),
            Error::<Test>::InvalidSignature
        );
    });
}

#[test]
fn submit_anchor_inactive_gateway_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        // Suspend the gateway
        assert_ok!(IotMonitoring::suspend_gateway(RuntimeOrigin::root(), 1));

        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");

        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::InactiveGateway
        );
    });
}

#[test]
fn submit_anchor_unknown_gateway_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let (public, sig_reg, device_id) = make_device(1);

        // Register device but NOT gateway
        assert_ok!(IotMonitoring::register_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
            public,
            sig_reg,
        ));

        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::GatewayNotFound
        );
    });
}

#[test]
fn submit_anchor_unknown_device_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();

        // Register gateway but NOT the device
        assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(1)));

        let (_, _, device_id) = make_device(1);
        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::DeviceNotFound
        );
    });
}

#[test]
fn submit_anchor_wrong_custodian_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();

        // Register account 2 (distributor, org 1) as a gateway with its own device
        let (public, sig_reg, device_id) = make_device(2);
        assert_ok!(IotMonitoring::register_gateway(RuntimeOrigin::signed(2)));
        assert_ok!(IotMonitoring::register_device(
            RuntimeOrigin::signed(2),
            device_id.clone(),
            public,
            sig_reg,
        ));

        // Batch custodian is org 0 (manufacturer), not org 1 (distributor)
        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            2, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(2), // distributor submitting for a manufacturer batch
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::BatchNotActiveOrWrongCustodian
        );
    });
}

#[test]
fn submit_anchor_from_ts_after_to_ts_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let from_ts = now - 100;
        let to_ts = now - 200; // to_ts < from_ts

        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::InvalidTimestampRange
        );
    });
}

#[test]
fn submit_anchor_too_far_in_future_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let from_ts = now + 100;
        let to_ts = now + 700; // > now + 300 — beyond the 5-minute window

        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::InvalidTimestampRange
        );
    });
}

#[test]
fn submit_anchor_out_of_order_timestamp_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();

        // First anchor: 800s ago to 400s ago
        let from1 = now - 800;
        let to1 = now - 400;
        let uri1 = uri(b"ipfs://QmFirst");
        let sig1 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(), from1, to1, &uri1,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::Ok,
            device_id.clone(), zero_root(),
            from1, to1, uri1.to_vec(), sig1,
        ));

        // Second anchor: from_ts is BEFORE to_ts of the first — overlapping
        let from2 = now - 500; // 500s ago, which is before to1 (400s ago)
        let to2 = now - 1;
        let uri2 = uri(b"ipfs://QmSecond");
        let sig2 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(), from2, to2, &uri2,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id, ComplianceFlag::Ok,
                device_id, zero_root(),
                from2, to2, uri2.to_vec(), sig2,
            ),
            Error::<Test>::OverlappingOrOutOfOrderTimestamp
        );
    });
}

#[test]
fn submit_anchor_batch_not_found_fails() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();
        let from_ts = now - 600;
        let to_ts = now - 1;
        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, 999, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), from_ts, to_ts, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                999, // non-existent batch
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                from_ts,
                to_ts,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::BatchNotFound
        );
    });
}

// ===================================================================
// SEQUENTIAL ANCHORS — MONOTONIC ENFORCEMENT
// ===================================================================

#[test]
fn sequential_anchors_work() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        let now = MockTime::get();

        // First window: 1000s ago → 500s ago
        let from1 = now - 1000;
        let to1 = now - 500;
        let uri1 = uri(b"ipfs://QmFirst");
        let sig1 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(), from1, to1, &uri1,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::Ok,
            device_id.clone(), zero_root(),
            from1, to1, uri1.to_vec(), sig1,
        ));

        // Second window: exactly where the first ended → now
        let from2 = to1; // from_ts == last to_ts is allowed (>= check)
        let to2 = now - 1;
        let uri2 = uri(b"ipfs://QmSecond");
        let sig2 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::TempBreach, zero_root(), from2, to2, &uri2,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::TempBreach,
            device_id.clone(), zero_root(),
            from2, to2, uri2.to_vec(), sig2,
        ));

        // Two anchors in storage
        let anchors = IotMonitoring::anchors_by_batch(batch_id);
        assert_eq!(anchors.len(), 2);
        assert_eq!(IotMonitoring::anchors(0).unwrap().compliance_flag, ComplianceFlag::Ok);
        assert_eq!(IotMonitoring::anchors(1).unwrap().compliance_flag, ComplianceFlag::TempBreach);
    });
}

// ===================================================================
// DEVICE SUSPEND / ACTIVATE
// ===================================================================

#[test]
fn suspend_device_by_owner_org_works() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        // Owner org account (account 1, org 0) suspends their own device
        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));

        assert!(!IotMonitoring::devices(&device_id).unwrap().active);

        System::assert_last_event(
            Event::DeviceStatusChanged { device_id, active: false }.into()
        );
    });
}

#[test]
fn suspend_device_by_admin_works() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        // Root (AdminOrigin) can suspend any device regardless of ownership
        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::root(),
            device_id.clone(),
        ));

        assert!(!IotMonitoring::devices(&device_id).unwrap().active);

        System::assert_last_event(
            Event::DeviceStatusChanged { device_id, active: false }.into()
        );
    });
}

#[test]
fn suspend_device_wrong_org_fails() {
    new_test_ext().execute_with(|| {
        // Device registered by account 1 (org 0 — manufacturer)
        let device_id = setup_device_and_gateway(1);

        // Account 2 (org 1 — distributor) tries to suspend it — not the owner org
        assert_noop!(
            IotMonitoring::suspend_device(
                RuntimeOrigin::signed(2),
                device_id,
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn suspend_device_unregistered_account_fails() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        // Account 99 has no org registration at all
        assert_noop!(
            IotMonitoring::suspend_device(
                RuntimeOrigin::signed(99),
                device_id,
            ),
            Error::<Test>::OrganizationNotFound
        );
    });
}

#[test]
fn suspend_nonexistent_device_fails() {
    new_test_ext().execute_with(|| {
        let (_, _, phantom_device_id) = make_device(42);

        assert_noop!(
            IotMonitoring::suspend_device(
                RuntimeOrigin::signed(1),
                phantom_device_id,
            ),
            Error::<Test>::DeviceNotFound
        );
    });
}

#[test]
fn suspend_device_blocks_anchor_submission() {
    // After suspension, submit_anchor must reject the device.
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);

        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));

        let now = MockTime::get();
        let storage_uri = uri(b"ipfs://QmTest");
        let sig = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok,
            zero_root(), now - 600, now - 1, &storage_uri,
        );

        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id,
                ComplianceFlag::Ok,
                device_id,
                zero_root(),
                now - 600, now - 1,
                storage_uri.to_vec(),
                sig,
            ),
            Error::<Test>::InactiveDevice
        );
    });
}

#[test]
fn suspend_device_idempotent() {
    // Suspending an already-suspended device must succeed silently —
    // setting active = false on an already-false value is a no-op write,
    // not an error condition.
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));
        // Second suspension — must not error
        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));

        assert!(!IotMonitoring::devices(&device_id).unwrap().active);
    });
}

#[test]
fn activate_device_by_owner_org_works() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));
        assert!(!IotMonitoring::devices(&device_id).unwrap().active);

        assert_ok!(IotMonitoring::activate_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));
        assert!(IotMonitoring::devices(&device_id).unwrap().active);

        System::assert_last_event(
            Event::DeviceStatusChanged { device_id, active: true }.into()
        );
    });
}

#[test]
fn activate_device_by_admin_works() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::root(),
            device_id.clone(),
        ));
        assert_ok!(IotMonitoring::activate_device(
            RuntimeOrigin::root(),
            device_id.clone(),
        ));

        assert!(IotMonitoring::devices(&device_id).unwrap().active);
    });
}

#[test]
fn activate_device_wrong_org_fails() {
    new_test_ext().execute_with(|| {
        let device_id = setup_device_and_gateway(1);

        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::root(),
            device_id.clone(),
        ));

        // Distributor (account 2, org 1) cannot reactivate manufacturer's device
        assert_noop!(
            IotMonitoring::activate_device(
                RuntimeOrigin::signed(2),
                device_id,
            ),
            Error::<Test>::NotAuthorized
        );
    });
}

#[test]
fn activate_nonexistent_device_fails() {
    new_test_ext().execute_with(|| {
        let (_, _, phantom_device_id) = make_device(42);

        assert_noop!(
            IotMonitoring::activate_device(
                RuntimeOrigin::signed(1),
                phantom_device_id,
            ),
            Error::<Test>::DeviceNotFound
        );
    });
}

#[test]
fn full_device_lifecycle_works() {
    // Register → submit anchor → suspend → anchor blocked →
    // activate → submit anchor again.
    // This is the complete operational lifecycle of a sensor device.
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let device_id = setup_device_and_gateway(1);
        let now = MockTime::get();

        // === Phase 1: device active, anchor succeeds ===
        let uri1 = uri(b"ipfs://QmPhase1");
        let sig1 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(),
            now - 800, now - 400, &uri1,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::Ok,
            device_id.clone(), zero_root(),
            now - 800, now - 400,
            uri1.to_vec(), sig1,
        ));
        assert_eq!(IotMonitoring::anchors_by_batch(batch_id).len(), 1);

        // === Phase 2: device suspended, anchor rejected ===
        assert_ok!(IotMonitoring::suspend_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));

        let uri2 = uri(b"ipfs://QmPhase2");
        let sig2 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(),
            now - 400, now - 1, &uri2,
        );
        assert_noop!(
            IotMonitoring::submit_anchor(
                RuntimeOrigin::signed(1),
                batch_id, ComplianceFlag::Ok,
                device_id.clone(), zero_root(),
                now - 400, now - 1,
                uri2.to_vec(), sig2,
            ),
            Error::<Test>::InactiveDevice
        );
        // Still only 1 anchor — the rejected call stored nothing
        assert_eq!(IotMonitoring::anchors_by_batch(batch_id).len(), 1);

        // === Phase 3: device reactivated, anchor succeeds again ===
        assert_ok!(IotMonitoring::activate_device(
            RuntimeOrigin::signed(1),
            device_id.clone(),
        ));

        let uri3 = uri(b"ipfs://QmPhase3");
        let sig3 = sign_anchor(
            1, batch_id, &device_id,
            &ComplianceFlag::Ok, zero_root(),
            now - 400, now - 1, &uri3,
        );
        assert_ok!(IotMonitoring::submit_anchor(
            RuntimeOrigin::signed(1),
            batch_id, ComplianceFlag::Ok,
            device_id.clone(), zero_root(),
            now - 400, now - 1,
            uri3.to_vec(), sig3,
        ));
        assert_eq!(IotMonitoring::anchors_by_batch(batch_id).len(), 2);

        // Device still belongs to the original org throughout
        assert_eq!(IotMonitoring::devices(&device_id).unwrap().owner_org, 0);
    });
}