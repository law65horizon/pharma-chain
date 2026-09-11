# Architecture

## Overview

This is a single Substrate solochain (`node/` + `runtime/`) whose runtime composes six FRAME
pallets. Five of them (`permissions`, `pharma-product`, `custody-transfer`, `iot-monitoring`,
`recall`) model a pharmaceutical supply chain and depend on each other directly through Rust
trait bounds and cross-pallet function calls — not just through the runtime's dispatch layer.
`pallet-template` is the unmodified upstream example pallet and has no relationship to the
domain pallets.

Consensus is **Aura** (round-robin block authoring) for block production and **GRANDPA** for
finality, both configured in `runtime/src/configs/mod.rs` and wired up in `node/src/service.rs`
— this part is unmodified from the solochain template.

## Pallet dependency graph

Each domain pallet's `Config` trait bounds declare its dependencies (e.g.
`pallet_custody_transfer::Config: frame_system::Config + pallet_permissions::Config +
pallet_pharma_product::Config`), and the runtime assigns pallet indices in
`runtime/src/lib.rs`'s `#[frame_support::runtime]` block:

```mermaid
flowchart TD
    System["System (index 0)"]
    Permissions["pallet-permissions (index 9)<br/>Organization registry"]
    PharmaProduct["pallet-pharma-product (index 10)<br/>Products, batches, status state machine"]
    CustodyTransfer["pallet-custody-transfer (index 8)<br/>Custody handovers"]
    IotMonitoring["pallet-iot-monitoring (index 11)<br/>Devices, gateways, telemetry anchors"]
    Recall["pallet-recall (index 12)<br/>Recalls & notifications"]

    Permissions -->|Config bound| PharmaProduct
    Permissions -->|Config bound| CustodyTransfer
    Permissions -->|Config bound| IotMonitoring
    Permissions -->|Config bound| Recall
    PharmaProduct -->|Config bound| CustodyTransfer
    PharmaProduct -->|Config bound| IotMonitoring
    PharmaProduct -->|Config bound| Recall

    CustodyTransfer -.->|"mark_in_transit() / complete_transfer() /<br/>restore_after_rejection()"| PharmaProduct
    Recall -.->|"internal_set_recalled()"| PharmaProduct
    IotMonitoring -.->|"reads batches() / current_custodian_org_id"| PharmaProduct
```

Solid arrows are `Config` trait dependencies (compile-time). Dotted arrows are runtime calls one
pallet makes directly into another pallet's `impl<T: Config> Pallet<T>` block — these are plain
Rust function calls between pallets in the same runtime, not cross-chain messages.

## `pallet-permissions` — the identity layer

Every other domain pallet resolves "who is calling, and what kind of organization are they" by
calling into `pallet_permissions::Pallet::<T>`: `get_org_id`, `get_org_by_account`, `is_regulator`,
`is_org_type`, `ensure_org_type`. Organizations are registered by `T::AdminOrigin` (wired to
`EnsureRoot<AccountId>` in `runtime/src/configs/mod.rs` — i.e. `sudo` for this MVP) via
`register_organization`, and carry an `OrganizationType` (`Manufacturer` / `Distributor` /
`Pharmacy` / `Regulator`) and an `OrganizationStatus` (`Active` / `Suspended`). No organizations
are seeded in genesis, so the sudo key must register the first organizations before anything else
in the chain can happen.

## `pallet-pharma-product` — products, batches, and the status state machine

Manufacturers register `DrugProduct`s (`register_product`) and mint `Batch`es against them
(`create_batch`). A batch's `BatchStatus` (`Active`, `InTransit`, `Recalled`, `Quarantined`,
`Expired`, `Dispensed`) moves through a transition matrix enforced by
`is_valid_transition`/`caller_may_make_transition` in `pallets/pharma-product/src/lib.rs`:

```mermaid
stateDiagram-v2
    [*] --> Active: create_batch
    Active --> InTransit: custody-transfer initiates
    Active --> Quarantined: flag_batch_for_inspection (regulator)
    Active --> Recalled: update_batch_status / recall
    Active --> Dispensed: dispense_units (fully consumed)
    InTransit --> Active: custody-transfer completes/rejects
    InTransit --> Quarantined: flag_batch_for_inspection (regulator)
    InTransit --> Recalled: update_batch_status / recall
    Quarantined --> Active: release_quarantine (regulator only)
    Quarantined --> Recalled: update_batch_status / recall
    Recalled --> [*]
    Expired --> [*]
    Dispensed --> [*]
```

`update_batch_status` is the general-purpose extrinsic for custodian/regulator-driven
transitions, but it explicitly refuses to produce or consume `InTransit` — that state is owned
exclusively by `pallet-custody-transfer`, which calls three `pub(crate)`-adjacent helper
functions directly (not through `update_batch_status`): `mark_in_transit`, `complete_transfer`,
and `restore_after_rejection`.

## Cross-pallet call: initiating and settling a custody transfer

A full transfer, tracing the actual file/function hops:

1. A custodian calls `custody_transfer.initiate_transfer(batch_id, to_org_id, notes)`
   (`pallets/custody-transfer/src/lib.rs`).
2. It calls `pallet_pharma_product::Pallet::<T>::ensure_is_custodian` to confirm the caller
   currently holds the batch, then `Self::is_valid_transfer_direction` to check the supply-chain
   topology (Manufacturer→Manufacturer/Distributor, Distributor→Distributor/Pharmacy; Pharmacy
   and Regulator cannot initiate transfers).
3. It records a `CustodyTransfer` (`Pending`), indexes it under `PendingTransfersFor` and
   `TransferHistory`, then calls `pallet_pharma_product::Pallet::<T>::mark_in_transit(batch_id,
   transfer_id)`, which flips the batch to `InTransit` and emits `BatchStatusUpdated` with
   `TriggerSource::TransferInitiated`.
4. The recipient calls `accept_transfer(transfer_id)`, which calls
   `pallet_pharma_product::Pallet::<T>::complete_transfer(batch_id, new_custodian_org_id,
   transfer_id)` — this moves `BatchesByCustodian` indexes, sets the batch back to `Active` under
   the new custodian, and emits both `BatchCustodianUpdated` and `BatchStatusUpdated`.
5. Alternatively the recipient calls `reject_transfer(transfer_id, reason)`, which calls
   `pallet_pharma_product::Pallet::<T>::restore_after_rejection(batch_id, prev_batch_status,
   transfer_id)` to put the batch back to its pre-transfer status (only `Active` is a valid
   `prev_batch_status`, since a transfer can only be initiated from `Active`).

## `pallet-iot-monitoring` — device/gateway registration and telemetry anchoring

Devices register an `ed25519` public key (`register_device`) and gateways register per-org
(`register_gateway`). `submit_anchor` is called by a gateway on behalf of one of its devices to
anchor a telemetry window (`from_ts..to_ts`, a Merkle root of the underlying readings, an
off-chain `storage_uri`, and a `ComplianceFlag`) to a batch. Before accepting an anchor, the
pallet:

- checks the gateway is active and owns the device (`pallets/iot-monitoring/src/lib.rs`),
- reads the batch via `pallet_pharma_product::Pallet::<T>::batches(batch_id)` and requires
  `Active` or `InTransit` status and that the gateway's org is the current custodian,
- enforces monotonic, non-overlapping timestamps per `(batch_id, device_id)` via
  `LastAnchorTs`,
- verifies an `ed25519` signature over a payload built by `build_anchor_payload` against the
  device's registered public key.

## `pallet-recall` — recalls and per-organization notifications

`initiate_recall` is callable by a product's manufacturer (own products only) or any regulator
(any product). It validates every supplied `batch_id` belongs to the `product_id`, calls
`pallet_pharma_product::Pallet::<T>::internal_set_recalled` for each batch (idempotent — a batch
already in a terminal state is a no-op), and builds a `BTreeMap<org_id, Vec<batch_id>>` so that
organizations holding multiple affected batches get exactly one `RecallNotification` each,
written to the `RecallNotifications` double map keyed by `(org_id, recall_id)`. This durable
storage lets an organization that was offline when the recall fired query
`RecallNotifications::iter_prefix(my_org_id)` on reconnect instead of relying on having seen the
`RecallInitiated` event. `submit_reconciliation` (manufacturer only) closes the loop by requiring
`quarantined_quantity + consumed_quantity == total_recalled_quantity`; `terminate_recall`
(regulator only) closes the recall record without reversing any batch's `Recalled` status, which
is terminal by design.

## Key design decisions evidenced in code

- **Identity is off the critical path for consensus, but on the critical path for every
  extrinsic.** There's no separate governance/DID pallet — `pallet-permissions` is a plain
  FRAME storage map gated by `EnsureRoot`, documented in its own source as an "MVP" stand-in for
  a future governance origin, with the `AdminOrigin` type left swappable without touching
  dependent pallets.
- **`InTransit` is a state owned by exactly one pallet.** `pallet-pharma-product`'s own
  `update_batch_status` extrinsic structurally cannot produce or consume `InTransit`
  (`is_valid_transition` excludes it in both directions for direct calls); only
  `pallet-custody-transfer`'s internal helpers can.
- **Regulator authority is transition-specific, not blanket.** `caller_may_make_transition`
  singles out `Quarantined → Active` as the one transition that requires regulator authority
  even though the custodian could otherwise self-serve most other transitions.
- **Recall notification fan-out is deduplicated per organization**, not per batch, via the
  `BTreeMap` grouping in `initiate_recall` — an org holding five recalled batches gets one
  notification record, not five.
