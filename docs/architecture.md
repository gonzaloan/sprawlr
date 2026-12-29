# Architecture

sprawlr is built as a hexagon: a pure domain in the middle, use cases around it, and adapters at the edges. AWS is one adapter among several; the demo account and the test doubles are others.

```mermaid
flowchart LR
  subgraph drivers["Drivers (how a person asks)"]
    cli["sprawlr-cli"]
    desk["sprawlr-desktop (Tauri)"]
    mcp["sprawlr-mcp"]
  end
  subgraph core["Core"]
    app["sprawlr-app\nuse cases + ports"]
    dom["sprawlr-domain\ngraph, inference, findings,\nflows, capacity, cleanup, IAM, logs"]
  end
  subgraph adapters["Driven adapters (where data comes from or goes)"]
    aws["sprawlr-aws\nInfraSource, HealthSource, ErrorLogSource, ConfigSource"]
    fs["sprawlr-fs\nSnapshotStore, docs and export writer"]
    demo["app::demo\nin-memory demo account"]
    docs["sprawlr-docs\nMarkdown + Mermaid"]
  end
  iac["sprawlr-iac\nTerraform + CloudFormation"]
  wasm["sprawlr-wasm\nthe design generator in the browser"]
  cli --> app
  desk --> app
  mcp --> app
  app --> dom
  app --> iac
  iac --> dom
  wasm --> iac
  aws -. implements .-> app
  fs -. implements .-> app
  demo -. implements .-> app
  docs --> dom
  cli --> docs
  desk --> docs
```

## Dependency rule

Arrows point inwards. Each crate may depend only on what is listed:

| Crate | Layer | May depend on | Never |
|---|---|---|---|
| `sprawlr-domain` | domain | `serde`, `petgraph`, `chrono`, `regex` | I/O, async, AWS SDKs, any other sprawlr crate |
| `sprawlr-iac` | domain (code from configuration) | `sprawlr-domain`, `serde`, `serde_json` | I/O, async, AWS SDKs |
| `sprawlr-app` | application | `sprawlr-domain`, `sprawlr-iac`, `anyhow`, `serde`, `serde_json`, `chrono` | AWS SDKs, file system, Tauri, reading the clock (callers pass `now`) |
| `sprawlr-docs` | adapter (presentation) | `sprawlr-domain` | I/O |
| `sprawlr-aws` | adapter (driven) | `sprawlr-app`, `sprawlr-iac`, `sprawlr-domain`, AWS SDKs | `sprawlr-fs`, drivers |
| `sprawlr-fs` | adapter (driven) | `sprawlr-app`, `sprawlr-docs`, `sprawlr-iac`, `sprawlr-domain` | AWS SDKs |
| `sprawlr-wasm` | driver (the web demo's design generator, compiled to WebAssembly) | `sprawlr-iac`, `serde`, `serde_json` | `sprawlr-app`, I/O, wasm-bindgen (three plain exports, JSON in and out) |
| `sprawlr-cli`, `sprawlr-mcp`, `app/src-tauri` | drivers | everything above | business rules (they wire, parse and print) |

Cargo enforces most of this: a crate cannot use what it does not list. Reviews enforce the rest (no rules in drivers, no I/O in the domain).

## Ports

Defined in `crates/sprawlr-app/src/ports.rs`.

| Port | Meaning | Adapters |
|---|---|---|
| `InfraSource` | The structure of an account: resources, containment, declared connections | `sprawlr_aws::Aws`, `sprawlr_app::demo::Demo` |
| `HealthSource` | Alarms, metrics, traces for resources already in the graph | `Aws`, `Demo` (no-op) |
| `ErrorLogSource` | Error lines from logs, kept as masked patterns | `Aws`, `Demo` (no-op) |
| `ConfigSource` | Each resource's whole configuration and its type's schema, read again for an export and never stored (ADR 0006) | `Aws` (Cloud Control `GetResource`, CloudFormation `DescribeType`), `Demo` (fictional configurations) |
| `SnapshotStore` | The latest snapshot between runs, and optionally the last full scans (to say what changed) | `sprawlr_fs::FileSnapshotStore` (keeps 30 scans in `history/`), in-memory store in tests |
| `SettingsStore` | The desktop app's choices (background refresh, notifications, last profile) | `sprawlr_fs::FileSettingsStore`, in-memory store in tests |
| `Notifier` | Tells a person something got worse while they were not looking | `TauriNotifier` (desktop driver, since it needs Tauri), inbox double in tests |

## Use cases

`crates/sprawlr-app/src/usecases.rs`:

- `scan_account`: discover, then add IAM reach (`domain::iam`). Read health and error logs if asked. Infer apps and environments, analyse, and save.
- `refresh_health`: same, from a snapshot, without rediscovering the structure. `RefreshOptions` says whether error logs are read again.
- `read_component_errors`: the error lines of one component of the stored scan, asked for from its panel. Nothing else is read, and the scan keeps its date.
- `reread`: a stored scan as this version reads it. Apps, flows and findings are worked out again from what was read then, without calling AWS. The desktop app opens the last scan this way, and so do the CLI and the MCP server.
- A scan and a refresh tell what changed against the previous full scan in the store (for a refresh, the scan before the one it refreshes), read with the same rules, and keep full scans in the history.
- `export_code` (`export.rs`): picks the resources of the account or an app, reads their configuration through `ConfigSource`, and has `sprawlr-iac` plan and write Terraform (awscc provider), CloudFormation and a README. Values that could be secrets become inputs. Drivers add the documentation and write the folder.
- `design_code` (`export.rs`): checks a drawn design (`sprawlr_iac::design::check`) and has `sprawlr-iac` plan and write the code it implies. No port: nothing exists yet to read. Drivers write the folder (`sprawlr design`, the Tauri commands `design_code` and `save_design_code`).
- `refresh_in_background`: health only (never discovery or logs) for the stored scan, then at most one notification for what got worse, once a day per item.

`queries` answers questions about a snapshot as plain data (status, apps, flows, a resource with its connections and evidence, blast radius, failures, recommendations, cleanup, search). The MCP server is a thin driver over it, and other drivers can reuse it.

Documentation is rendered by `sprawlr_docs::render(&Snapshot)` and written by `sprawlr_fs::write_docs`.

## Inside the domain

| Module | Does |
|---|---|
| `model`, `graph` | Nodes, typed edges with evidence (`Permitted < Declared < Observed`), containment, the `Snapshot` |
| `infer` | Apps and environments from tags, stacks, naming, containment and connections; each answer says how it was found |
| `analysis` | Findings (security, reliability, drift between environments) |
| `insights::{flows, capacity, rules, lifecycle, signals}` | Flows from entry points, headroom and what-if, recommendations, cleanup |
| `iam` | Policy evaluation: what a role allows, as `Permitted` edges and, by service, on the role (`attrs.access`); broad grants as findings; who a trust policy lets take a role on |
| `logs` | Error lines reduced to masked templates, and what to check first for the ones with a usual cause |
| `status` | The account in one line for the tray: level, headline, items, flows with errors, cleanup; what got worse between two reads |
| `changes` | What changed between two scans of the same account, stored with the snapshot |
| `fixtures` (feature) | The fictional demo account used by tests and the demo adapter |

## The snapshot contract

`Snapshot` (Rust, `sprawlr-domain/src/graph.rs`) is the only thing the UI receives. Its TypeScript mirror is `app/src/domain/types.ts`. A field added in Rust must be added there in the same change, with `#[serde(default)]` on the Rust side so older snapshots still load.

## Frontend

```
app/src/
  domain/      pure view logic over a snapshot (no React, no I/O), unit tested with vitest
  platform/    the Backend port and its adapters: tauri.ts (desktop), web.ts (browser demo)
  features/    one folder per feature: canvas (the diagram, its layout and the flow steps; layout.ts picks elk.ts, or arrange.ts for one drawn by app: no VPC, or a big one), shell (top bar, rail, menus),
               details, group (the components one tile stands for), apps, briefing, cleanup, export, design (draw a service, see its code), navigation (Find),
               scan, tray, changes
  ui/          small shared components: icons and the mark of each kind (icons.ts, Icon, KindMark), Wordmark, CloseButton, Spark
  demo/        the bundled fictional account and freshen(), which keeps its read looking recent
  app/         the shell that composes features
```

Features read data through `domain` and reach the outside only through `useBackend()`. Nothing outside `platform/` imports `@tauri-apps/*`.

## Data flow of a scan

```mermaid
sequenceDiagram
  participant UI as Desktop UI
  participant T as Tauri command
  participant U as scan_account
  participant A as Aws adapter
  participant D as Domain
  participant S as FileSnapshotStore
  UI->>T: scan(profile, regions, options)
  T->>U: scan_account(Aws, options, store)
  U->>A: discover()
  A-->>U: graph + warnings
  U->>D: iam::apply
  U->>A: read_health(graph), read_errors(graph)
  U->>D: infer, snapshot (findings + insights)
  U->>S: save(snapshot)
  U-->>T: ScanResult
  T-->>UI: snapshot + warnings
```
