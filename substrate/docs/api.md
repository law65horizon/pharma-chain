# API Reference — Runtime Extrinsics

This runtime exposes a FRAME/Substrate dispatchable API, not REST/GraphQL/gRPC/CLI. Each
extrinsic is a signed (or `sudo`-wrapped) transaction submitted to the chain, callable via
`polkadot.js` or any Substrate-compatible client using the pallet name (camelCase in the API,
e.g. `pharmaProduct`) and the call name. Types are as declared in the pallet's `#[pallet::call]`
block; `Vec<u8>` byte-vector arguments are bounded on-chain (see each entry) and truncating
`try_from` failures return the pallet's `ValueTooLong`/`NameTooLong`/`ReasonTooLong`/`TextTooLong`
error.

## `pallet-permissions` (`pallets/permissions/src/lib.rs`)

Organization registry. All calls require `T::AdminOrigin` (wired to `EnsureRoot<AccountId>`, i.e.
`sudo`, in `runtime/src/configs/mod.rs`).

| Call | Params | Authorization | Behavior |
|---|---|---|---|
| `register_organization` | `account_id: AccountId`, `name: Vec<u8>` (≤128 bytes), `org_type: OrganizationType` | `AdminOrigin` | Fails with `AccountAlreadyRegistered` if `account_id` already maps to an org. Assigns the next `org_id`, status `Active`. Emits `OrganizationRegistered`. |
| `suspend_organization` | `org_id: u64` | `AdminOrigin` | Sets status to `Suspended`. Fails `OrganizationNotFound` if unknown. Emits `OrganizationStatusChanged`. |
| `reactivate_organization` | `org_id: u64` | `AdminOrigin` | Sets status to `Active`. Emits `OrganizationStatusChanged`. |
| `update_organization_account` | `org_id: u64`, `new_account: AccountId` | `AdminOrigin` | Rebinds the org to a new signing account; fails `AccountAlreadyRegistered` if `new_account` is already bound elsewhere. Emits `OrganizationAccountUpdated`. |

`OrganizationType`: `Manufacturer | Distributor | Pharmacy | Regulator`.
`OrganizationStatus`: `Active | Suspended`.

## `pallet-pharma-product` (`pallets/pharma-product/src/lib.rs`)

| Call | Params | Authorization | Behavior |
|---|---|---|---|
| `register_product` | `generic_name`, `brand_name: Vec<u8>` (≤128), `dosage_form: Vec<u8>` (≤64), `strength`, `ndc_code: Vec<u8>` (≤32), `storage_temp_min: i16`, `storage_temp_max: i16` | Caller must be an active `Manufacturer` org | Requires `storage_temp_min < storage_temp_max`. Emits `ProductRegistered`. |
| `create_batch` | `product_id: u64`, `manufacturing_date: u64`, `expiration_date: u64`, `quantity: u32`, `manufacturing_facility: Vec<u8>` (≤128) | Caller must be the product's registered manufacturer | Requires `expiration_date > manufacturing_date` and `quantity > 0`. New batch starts `Active`, custodian = manufacturer. Emits `BatchCreated`. |
| `update_batch_status` | `batch_id: u64`, `new_status: BatchStatus` | Current custodian **or** any regulator | Validated against the transition matrix (`is_valid_transition`) and per-transition authority (`caller_may_make_transition` — `Quarantined → Active` requires a regulator). Never accepts/produces `InTransit`. Emits `BatchStatusUpdated`. |
| `flag_batch_for_inspection` | `batch_id: u64`, `reason: Vec<u8>` (≤256, mandatory) | Regulator only | Valid only from `Active`/`InTransit` → `Quarantined`. Emits `BatchStatusUpdated` and `BatchFlaggedForInspection`. |
| `release_quarantine` | `batch_id: u64`, `notes: Vec<u8>` (≤256, mandatory) | Regulator only | Valid only `Quarantined → Active`. Emits `BatchStatusUpdated` and `QuarantineReleased`. |
| `dispense_units` | `batch_id: u64`, `quantity: u32` | Caller must be a `Pharmacy` org **and** the batch's current custodian | Batch must be `Active` and unexpired (`T::UnixTime::now() < expiration_date`). Cumulative `dispensed_quantity` must not exceed `quantity` (`QuantityExceedsAvailable` otherwise). Auto-transitions the batch to `Dispensed` when fully consumed. Emits `UnitsDispensed`, and `BatchStatusUpdated` if fully dispensed. |

`BatchStatus`: `Active | InTransit | Recalled | Quarantined | Expired | Dispensed`
(see the state diagram in `docs/ARCHITECTURE.md` for the full transition matrix).

Also exposes crate-internal (non-extrinsic) functions called by other pallets:
`ensure_is_custodian`, `mark_in_transit`, `complete_transfer`, `restore_after_rejection`,
`internal_set_recalled` — see `docs/ARCHITECTURE.md`.

## `pallet-custody-transfer` (`pallets/custody-transfer/src/lib.rs`)

| Call | Params | Authorization | Behavior |
|---|---|---|---|
| `initiate_transfer` | `batch_id: u64`, `to_org_id: u64`, `notes: Vec<u8>` (≤256) | Caller must be the batch's current custodian | Rejects self-transfers (`CannotTransferToSelf`) and directions outside the supply-chain topology (`InvalidTransferDirection`: only Manufacturer→{Manufacturer,Distributor} and Distributor→{Distributor,Pharmacy} are valid). Recipient org must be `Active`. Batch must be `Active` (not already `InTransit`). Marks batch `InTransit` via `pallet-pharma-product`. Emits `TransferInitiated`. |
| `accept_transfer` | `transfer_id: u64` | Caller's org must be the transfer's `to_org_id` | Transfer must still be `Pending`. Completes the custody handover via `pallet-pharma-product::complete_transfer`. Emits `TransferAccepted`. |
| `reject_transfer` | `transfer_id: u64`, `reason: Vec<u8>` (≤256) | Caller's org must be the transfer's `to_org_id` | Transfer must still be `Pending`. Restores the batch's prior status via `pallet-pharma-product::restore_after_rejection`. Emits `TransferRejected`. |

`TransferStatus`: `Pending | Accepted | Rejected`.

## `pallet-iot-monitoring` (`pallets/iot-monitoring/src/lib.rs`)

| Call | Params | Authorization | Behavior |
|---|---|---|---|
| `register_device` | `device_id: BoundedVec<u8, 32>`, `public_key: ed25519::Public`, `device_signature: ed25519::Signature` | Any registered org account | Fails `DeviceAlreadyRegistered` if the ID is taken. Requires a valid signature over `build_registration_payload(device_id, public_key)`. Emits `DeviceRegistered`. |
| `register_gateway` | *(none)* | Any registered org account | One gateway per calling account (`GatewayAlreadyRegistered` otherwise). Emits `GateWayRegistered`. |
| `submit_anchor` | `batch_id: u64`, `compliance_flag: ComplianceFlag`, `device_id`, `merkle_root: H256`, `from_ts: u64`, `to_ts: u64`, `storage_uri: Vec<u8>` (≤256), `device_signature` | Caller must be an active, registered gateway; the device must belong to the same org and be active | Batch must be `Active`/`InTransit` and its custodian must equal the gateway's org. Requires `from_ts < to_ts`, `from_ts` ≥ the device's last anchored `to_ts` on this batch (no overlap/out-of-order), and `to_ts` no more than 300s ahead of the on-chain clock. Verifies `device_signature` against `build_anchor_payload(...)`. Emits `AnchorSubmitted`. |
| `suspend_gateway` / `activate_gateway` | `gateway: AccountId` | `AdminOrigin` | Flips the gateway's `active` flag. Emits `GateWayStatusChanged`. |
| `suspend_device` / `activate_device` | `device_id` | `AdminOrigin`, **or** a signed account from the device's owning org | Flips the device's `active` flag. Emits `DeviceStatusChanged`. |

`ComplianceFlag`: `Ok | TempBreach | HumidityBreach | ShockDetected | DeviceOffline |
ManualReviewOffline`.

## `pallet-recall` (`pallets/recall/src/lib.rs`)

| Call | Params | Authorization | Behavior |
|---|---|---|---|
| `initiate_recall` | `product_id: u64`, `affected_batches: BoundedVec<u64, 50>`, `class: RecallClass`, `reason: Vec<u8>` (≤512, mandatory) | Caller's org must be a `Manufacturer` (own products only) or a `Regulator` (any product) | Every batch ID must belong to `product_id` (`BatchProductMismatch` otherwise). Recalls each batch via `pallet-pharma-product::internal_set_recalled` (idempotent on already-terminal batches). Writes one `RecallNotification` per unique custodian org. Emits `RecallInitiated` with the full custodian org list. |
| `submit_reconciliation` | `recall_id: u64`, `quarantined_quantity: u32`, `consumed_quantity: u32` | Caller must be the recalled product's manufacturer | Requires `quarantined_quantity + consumed_quantity == total_recalled_quantity` (`ReconciliationFailed` otherwise). Sets recall status to `Completed`. Emits `RecallCompleted`. |
| `terminate_recall` | `recall_id: u64`, `termination_notes: Vec<u8>` (≤512, mandatory) | Regulator only | Fails `RecallAlreadyTerminated` if already terminated. Does not reverse any batch's `Recalled` status. Emits `RecallTerminated`. |
| `acknowledge_recall_notification` | `recall_id: u64` | Any account belonging to the notified org | Flips the org's `RecallNotifications` entry to `acknowledged: true` (`AlreadyAcknowledged` if already set). Emits `RecallNotificationAcknowledged`. |

`RecallClass`: `ClassI | ClassII | ClassIII`. `InitiatorType`: `Manufacturer | Regulator`.
`RecallStatus`: `Recalled | Completed | Terminated`.

## `pallet-template` (`pallets/template/src/lib.rs`)

Unmodified upstream Substrate example pallet (`do_something` / `cause_error`, a single
`Something` storage value). Wired into the runtime at pallet index 7 but unrelated to the pharma
supply-chain domain — see the pallet's own `pallets/template/README.md` for its (generic)
documentation.
