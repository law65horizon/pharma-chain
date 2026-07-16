// pallets/custody-transfer/src/tests.rs

use crate::{mock::*, Error, Event, TransferStatus};
use frame_support::{assert_noop, assert_ok};
use pallet_pharma_product::BatchStatus;

#[test]
fn initiate_transfer_works() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor_org_id = 1; // MedDistrib from genesis

        // Initiate transfer
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Shipping to distributor".to_vec(),
        ));

        // Check transfer created
        let transfer = CustodyTransfer::transfers(0).unwrap();
        assert_eq!(transfer.transfer_id, 0);
        assert_eq!(transfer.batch_id, batch_id);
        assert_eq!(transfer.from_org_id, 0); // manufacturer org_id
        assert_eq!(transfer.to_org_id, distributor_org_id);
        assert_eq!(transfer.status, TransferStatus::Pending);

        // Check added to recipient's pending
        let pending = CustodyTransfer::get_pending_transfers(distributor_org_id);
        assert_eq!(pending, vec![0]);

        // Check added to batch history
        let history = CustodyTransfer::get_transfer_history_for_batch(batch_id);
        assert_eq!(history, vec![0]);

        // Check batch status updated to InTransit
        let batch = PharmaProduct::batches(batch_id).unwrap();
        assert_eq!(batch.status, BatchStatus::InTransit);

        // Check event
        System::assert_last_event(
            Event::TransferInitiated {
                transfer_id: 0,
                batch_id,
                from_org_id: 0,
                to_org_id: distributor_org_id,
                initiated_by: manufacturer,
            }
            .into(),
        );
    });
}

#[test]
fn initiate_transfer_not_custodian_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let non_custodian = 2; // Distributor, not manufacturer
        let pharmacy_org_id = 2;

        // Try to initiate transfer when not custodian
        assert_noop!(
            CustodyTransfer::initiate_transfer(
                RuntimeOrigin::signed(non_custodian),
                batch_id,
                pharmacy_org_id,
                b"Notes".to_vec(),
            ),
            pallet_pharma_product::Error::<Test>::NotCustodian
        );
    });
}

#[test]
fn initiate_transfer_to_self_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let manufacturer_org_id = 0;

        // Try to transfer to self
        assert_noop!(
            CustodyTransfer::initiate_transfer(
                RuntimeOrigin::signed(manufacturer),
                batch_id,
                manufacturer_org_id, // Same as from_org_id
                b"Notes".to_vec(),
            ),
            Error::<Test>::CannotTransferToSelf
        );
    });
}

#[test]
fn initiate_transfer_invalid_recipient_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let to_org_id = 2;
        let invalid_org_id = 999;

        // Try to transfer to non-existent org
        assert_noop!(
            CustodyTransfer::initiate_transfer(
                RuntimeOrigin::signed(manufacturer),
                batch_id,
                invalid_org_id,
                b"Notes".to_vec(),
            ),
            Error::<Test>::RecipientNotFound
        );

        // Try to transfer to invalid org type
        assert_noop!(
            CustodyTransfer::initiate_transfer(
                RuntimeOrigin::signed(manufacturer), 
                batch_id, 
                to_org_id, 
                b"notes".to_vec(),
            ),
            Error::<Test>::InvalidTransferDirection
        );
    });
}

#[test]
fn accept_transfer_works() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor = 2;
        let distributor_org_id = 1;

        // Initiate transfer
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Shipping".to_vec(),
        ));

        // Accept transfer
        assert_ok!(CustodyTransfer::accept_transfer(
            RuntimeOrigin::signed(distributor),
            0, // transfer_id
        ));

        // Check transfer updated
        let transfer = CustodyTransfer::transfers(0).unwrap();
        assert_eq!(transfer.status, TransferStatus::Accepted);
        assert!(transfer.accepted_at.is_some());

        // Check removed from pending
        let pending = CustodyTransfer::get_pending_transfers(distributor_org_id);
        assert_eq!(pending, vec![0u64; 0]);

        // Check batch custodian updated
        let batch = PharmaProduct::batches(batch_id).unwrap();
        assert_eq!(batch.current_custodian_org_id, distributor_org_id);

        // Check batch status back to Active
        assert_eq!(batch.status, BatchStatus::Active);

        // Check event
        System::assert_last_event(
            Event::TransferAccepted {
                transfer_id: 0,
                batch_id,
                by_org_id: distributor_org_id,
                accepted_by: distributor,
            }
            .into(),
        );
    });
}

#[test]
fn accept_transfer_not_recipient_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor_org_id = 1;
        let pharmacy = 3; // Not the recipient

        // Initiate transfer to distributor
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Shipping".to_vec(),
        ));

        // Pharmacy tries to accept (but it's not for them)
        assert_noop!(
            CustodyTransfer::accept_transfer(
                RuntimeOrigin::signed(pharmacy),
                0,
            ),
            Error::<Test>::NotRecipient
        );
    });
}

#[test]
fn accept_transfer_already_processed_fails() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor = 2;
        let distributor_org_id = 1;

        // Initiate transfer
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Shipping".to_vec(),
        ));

        // Accept once
        assert_ok!(CustodyTransfer::accept_transfer(
            RuntimeOrigin::signed(distributor),
            0,
        ));

        // Try to accept again
        assert_noop!(
            CustodyTransfer::accept_transfer(
                RuntimeOrigin::signed(distributor),
                0,
            ),
            Error::<Test>::TransferAlreadyProcessed
        );
    });
}

#[test]
fn reject_transfer_works() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor = 2;
        let distributor_org_id = 1;

        // Initiate transfer
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Shipping".to_vec(),
        ));

        // Reject transfer
        assert_ok!(CustodyTransfer::reject_transfer(
            RuntimeOrigin::signed(distributor),
            0,
            b"Damaged packaging".to_vec(),
        ));

        // Check transfer updated
        let transfer = CustodyTransfer::transfers(0).unwrap();
        assert_eq!(transfer.status, TransferStatus::Rejected);
        assert!(transfer.rejected_at.is_some());
        assert_eq!(
            transfer.rejection_reason.unwrap().to_vec(),
            b"Damaged packaging".to_vec()
        );

        // Check removed from pending
        let pending = CustodyTransfer::get_pending_transfers(distributor_org_id);
        assert_eq!(pending, vec![0u64; 0]);

        // Check batch custodian unchanged (still manufacturer)
        let batch = PharmaProduct::batches(batch_id).unwrap();
        assert_eq!(batch.current_custodian_org_id, 0); // manufacturer

        // Check batch status back to Active
        assert_eq!(batch.status, BatchStatus::Active);

        // Check event
        System::assert_last_event(
            Event::TransferRejected {
                transfer_id: 0,
                batch_id,
                by_org_id: distributor_org_id,
            }
            .into(),
        );
    });
}

#[test]
fn complete_supply_chain_flow() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor = 2;
        let pharmacy = 3;
        let manufacturer_org_id = 0;
        let distributor_org_id = 1;
        let pharmacy_org_id = 2;

        // === Transfer 1: Manufacturer → Distributor ===

        // Initiate
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"To warehouse".to_vec(),
        ));

        // Check manufacturer's inventory before transfer
        let mfg_inventory_before = PharmaProduct::get_batches_for_custodian(manufacturer_org_id);
        assert_eq!(mfg_inventory_before, vec![batch_id]);

        // Accept
        assert_ok!(CustodyTransfer::accept_transfer(
            RuntimeOrigin::signed(distributor),
            0,
        ));

        // Verify custodian changed
        let batch = PharmaProduct::batches(batch_id).unwrap();
        assert_eq!(batch.current_custodian_org_id, distributor_org_id);

        // Check inventories
        let mfg_inventory = PharmaProduct::get_batches_for_custodian(manufacturer_org_id);
        assert_eq!(mfg_inventory, vec![0u64; 0]);

        let dist_inventory = PharmaProduct::get_batches_for_custodian(distributor_org_id);
        assert_eq!(dist_inventory, vec![batch_id]);

        // === Transfer 2: Distributor → Pharmacy ===

        // Initiate
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(distributor),
            batch_id,
            pharmacy_org_id,
            b"To pharmacy".to_vec(),
        ));

        // Accept
        assert_ok!(CustodyTransfer::accept_transfer(
            RuntimeOrigin::signed(pharmacy),
            1, // transfer_id
        ));

        // Verify final custodian
        let batch = PharmaProduct::batches(batch_id).unwrap();
        assert_eq!(batch.current_custodian_org_id, pharmacy_org_id);

        // Check final inventories
        let dist_inventory = PharmaProduct::get_batches_for_custodian(distributor_org_id);
        assert_eq!(dist_inventory, vec![0u64; 0]);

        let pharm_inventory = PharmaProduct::get_batches_for_custodian(pharmacy_org_id);
        assert_eq!(pharm_inventory, vec![batch_id]);

        // Verify complete history
        let history = CustodyTransfer::get_transfer_history_for_batch(batch_id);
        assert_eq!(history, vec![0, 1]);

        let custody_chain = CustodyTransfer::get_custody_chain(batch_id);
        assert_eq!(custody_chain.len(), 2);
        assert_eq!(custody_chain[0].from_org_id, manufacturer_org_id);
        assert_eq!(custody_chain[0].to_org_id, distributor_org_id);
        assert_eq!(custody_chain[1].from_org_id, distributor_org_id);
        assert_eq!(custody_chain[1].to_org_id, pharmacy_org_id);
    });
}

#[test]
fn helper_functions_work() {
    new_test_ext().execute_with(|| {
        let (_product_id, batch_id) = create_test_batch();
        let manufacturer = 1;
        let distributor_org_id = 1;

        // Initiate transfer
        assert_ok!(CustodyTransfer::initiate_transfer(
            RuntimeOrigin::signed(manufacturer),
            batch_id,
            distributor_org_id,
            b"Notes".to_vec(),
        ));

        // Test helper functions
        assert!(CustodyTransfer::transfer_exists(0));
        assert!(!CustodyTransfer::transfer_exists(999));

        let transfer = CustodyTransfer::get_transfer(0).unwrap();
        assert_eq!(transfer.transfer_id, 0);

        let pending = CustodyTransfer::get_pending_transfers(distributor_org_id);
        assert_eq!(pending, vec![0]);

        let history = CustodyTransfer::get_transfer_history_for_batch(batch_id);
        assert_eq!(history, vec![0]);

        assert!(CustodyTransfer::has_pending_transfer(batch_id));

        let pending_transfer = CustodyTransfer::get_pending_transfer_for_batch(batch_id).unwrap();
        assert_eq!(pending_transfer.transfer_id, 0);
        assert_eq!(pending_transfer.status, TransferStatus::Pending);
    });
}