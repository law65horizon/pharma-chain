# Pharma Supply Chain Solochain

A [Substrate](https://substrate.io/) solochain node whose runtime implements a pharmaceutical
supply-chain: organization onboarding, product/batch registration, custody handover between
supply-chain participants, IoT-anchored cold-chain monitoring, and product recalls.

> This started from the [Substrate solochain node template](https://github.com/paritytech/polkadot-sdk-solochain-template)
> (hence the `solochain-template-node` / `solochain-template-runtime` package names and the
> upstream template pallet still wired into the runtime) and has been extended with five
> domain-specific pallets under `pallets/`.

## Tech stack

- **Rust** / [Substrate (Polkadot SDK)](https://substrate.io/) — FRAME runtime framework
- Consensus: **Aura** (block authoring) + **GRANDPA** (finality)
- Pallets composed via the `#[frame_support::runtime]` macro in `runtime/src/lib.rs`
- `parity-scale-codec` for on-chain encoding, `sp-core`/`ed25519` signatures for IoT device auth

## Pallets

| Pallet | Crate | Purpose |
|---|---|---|
| `permissions` | `pallet-permissions` | Registers organizations (Manufacturer / Distributor / Pharmacy / Regulator) and their status; every other pallet checks identity against this one |
| `pharma-product` | `pallet-pharma-product` | Product and batch registry, and the batch status state machine (`Active → InTransit → …`) |
| `custody-transfer` | `pallet-custody-transfer` | Propose/accept/reject custody handovers of a batch between organizations |
| `iot-monitoring` | `pallet-iot-monitoring` | Registers IoT devices/gateways and anchors signed cold-chain telemetry (Merkle root + off-chain storage URI) to a batch |
| `recall` | `pallet-recall` | Initiates and tracks product recalls across affected batches, with per-organization notifications |
| `template` | `pallet-template` | Unmodified upstream Substrate example pallet, still wired into the runtime at pallet index 7 |

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for how these pallets call into one another
and [`docs/API.md`](./docs/API.md) for every extrinsic's parameters and authorization rules.

## Prerequisites

- Rust, installed via the toolchain pinned in [`env-setup/rust-toolchain.toml`](./env-setup/rust-toolchain.toml)
- The platform packages listed in [`docs/rust-setup.md`](./docs/rust-setup.md), or the
  [Nix](https://nixos.org/) flake in [`env-setup/`](./env-setup/) for a reproducible dev shell
  (`direnv allow` once [direnv](https://github.com/nix-community/nix-direnv) is installed)

## Build

```sh
cargo build --release
```

## Run a development chain

```sh
./target/release/solochain-template-node --dev
```

or, using the bundled convenience script (persists chain state under `./chain-state`):

```sh
./start.sh
```

To purge a development chain's state:

```sh
./target/release/solochain-template-node purge-chain --dev
```

Development chains use the **Alice** and **Bob** accounts as validator authorities and **Alice**
as the `sudo` key. No organizations are pre-registered in genesis — `pallet-permissions` has no
entries wired into `runtime/src/genesis_config_presets.rs` — so the sudo account must call
`permissions.registerOrganization` (via `sudo.sudo`) to onboard the first
manufacturer/distributor/pharmacy/regulator before any product/custody/recall extrinsics will
succeed.

Explore the node's CLI:

```sh
./target/release/solochain-template-node -h
```

## Test

Run a single pallet's test suite (all five custom pallets ship `mock.rs` + `tests.rs`):

```sh
cargo test -p pallet-permissions
cargo test -p pallet-pharma-product
cargo test -p pallet-custody-transfer
cargo test -p pallet-iot-monitoring
cargo test -p pallet-recall
```

Or the whole workspace:

```sh
cargo test
```

## Docker

```sh
docker build -t pharma-chain-node .
docker run -p 30333:30333 -p 9944:9944 pharma-chain-node --dev
```

The [`Dockerfile`](./Dockerfile) builds with `cargo build --locked --release` on
`paritytech/ci-unified` and ships the resulting binary on `parity/base-bin`, exposing
`30333` (p2p), `9933`/`9944` (RPC/WS) and `9615` (Prometheus).

## Project structure

```
node/                 Node binary: chain spec, service (Aura/GRANDPA), RPC, CLI
runtime/              FRAME runtime: pallet composition, Config impls, genesis presets
pallets/
  permissions/         Organization registry (Manufacturer/Distributor/Pharmacy/Regulator)
  pharma-product/      Product + batch registry, batch status state machine
  custody-transfer/    Batch custody handover between organizations
  iot-monitoring/      IoT device/gateway registration, signed telemetry anchoring
  recall/              Product recalls, per-org recall notifications
  template/            Unmodified upstream FRAME example pallet
docs/                 rust-setup.md (pre-existing), ARCHITECTURE.md, API.md
env-setup/            Nix flake + pinned Rust toolchain for a reproducible dev shell
```

## License

[Unlicense](./LICENSE) (public domain) per the `LICENSE` file and the `node`/`runtime` package
metadata. The workspace-level `license` field in the root `Cargo.toml` still says `MIT-0`,
inherited from the upstream template — the `LICENSE` file is the source of truth.
