# Changelog

Notable changes to sprawlr. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

- One diagram replaces the Map and Architecture tabs: the account drawn the way AWS architecture diagrams are, top to bottom, opened close enough to read the AWS Cloud. Lines go around the boxes they don't belong to. The internet comes first, then the AWS Cloud, each region, its VPCs with their public and private subnets, and the services outside any VPC. IAM roles, keys and secrets are no longer boxes: the panel of each component names them.
  - **Flows:** choosing one numbers its steps where each arrow leaves its component, from 1, matching the list beside it. Each line has its own way in and out of a component, so a flow can be followed on the diagram.
  - **What a flow is going through:** the list names where most errors are and their message, what the caller sees, and how that ties to the component that reaches its limit first ("checkout-api writes checkout-orders-db, the first to reach its limit").
  - **Apps:** choosing one lights its components and what they talk to, and opens its flows and what needs attention in it.
  - **What needs attention:** one list of insights and findings for the environment shown, with what each item is about lit on the diagram.
  - **Clicks:**
    - a component opens what it does in a sentence, then what needs attention, its last 24 hours and the secrets and keys it uses; its configuration, connections and permissions are folded below;
    - a line opens how sprawlr knows the connection, in words ("Load balancer target group", "VPC Flow Logs").
  - **Marks on the diagram:** components new or changed since the last scan say so. A dot marks what to act on now (red) or plan for (amber). Connections only IAM allows stay dotted, and the legend turns them all on.
  - **Bigger accounts:** more than six components of one kind in one place collapse into one tile that opens on a click.
- Databases are placed in the subnets of their RDS subnet group, read in the same scan (`rds:Describe*` already allows it). Lambda functions in a VPC are placed in their subnets too.
- Removed:
  - the in-app Documentation view: Export writes the documentation, and the web demo links to the demo account's pages;
  - the Capacity lens and its traffic slider: what saturates first, and at what traffic, is in What needs attention, in each flow and in each component's panel;
  - the sidebar lists of resources shared by several apps or by none, which are on the diagram and in Find.
- Export as code: the whole account or one app as a Terraform project (awscc provider) and CloudFormation templates, with the documentation, from each resource's live configuration. Resources refer to each other in the code, and every resource has an import, so `terraform plan` checks the code against the account: it should import everything and change nothing. Values that could be secrets become inputs you fill in, never written. Resources a CloudFormation stack already manages are left out with the stack's name. In the desktop app and with `sprawlr export`; it needs the new `OptionalExport` statement in `iam-policy.json`.
- Design a service: draw a serverless service on the same diagram (API Gateway HTTP, Lambda, SQS, SNS, EventBridge, DynamoDB, S3) and get the Terraform (awscc) and CloudFormation that deploy it, with what the drawing implies already wired: a role per function allowed only what its connections need, environment variables that refer to what it talks to, event source mappings, subscriptions, queue policies, rules and permissions limited to their source. Connections the code can't be written for can't be drawn, and the panel says why; so can't functions that would invoke each other without end, through queues, topics, buses or direct calls. Start from an app of the account to redraw it. The README lists what each function may do, its variables and what was decided for you, and each API's URL is an output. The desktop app shows the code as you draw and saves it in a folder named after the service inside the one you pick; `sprawlr design --in design.json --out folder` writes it too, and the web demo downloads the design for it.
- A DynamoDB table's key is written as the JSON string the awscc provider expects, so exported tables pass `terraform validate`.
- Each resource says how its zones are configured ("Multi-AZ", "2 AZs"), and each subnet tier names its zones. The resource panel names the availability zones a resource runs in.
- Opening a resource answers what it does, who uses it, what it may do and how it is set up. An IAM role shows who can take it on (from its trust policy, read in the same IAM call), what in the scan does, and what it may do by service, with the resources it reaches. Functions and services name the role they run as; tables, buckets and queues list the roles IAM lets in. Settings read as words, with the JSON one click away, and the panel shows what changed on the resource since the last scan. Scan again to see trust policies; older scans say so.
- Back and Forward buttons (⌘[ and ⌘] in the Mac app). In the web demo every place has a URL, so the browser's Back and links work too; links from before the single diagram still open. Escape closes the panel, then what needs attention, then the flow or app. A link to something the snapshot on screen doesn't have opens the whole account.
- The environment switch appears only when some app runs in more than one environment, instead of hiding resources in accounts that have none.
- The demo account's diagram, attention list and tray always show a recent read, instead of aging with the date the demo was generated.
- A domain's extension is no longer read as an environment: a site at `example.dev` is not "dev", and neither is everything it calls.
- Resources named after an app that tags or a CloudFormation stack already name join it (`aws-quiz-guide-progress` joins quiz-guide). Names that start with a verb are grouped by what follows (`get-quotes-*`, not `get`).
- KMS keys are named by their alias, and AWS managed keys (`aws/s3`) say so and belong to no app. This needs `kms:ListAliases`, now in `iam-policy.json`; without it keys show their description or id, and the scan says what to add.
- When AWS limits how fast resources can be read (KMS keys, for example), a scan slows down and tries again instead of leaving them half-read. If it still can't, the warning says so in AWS's words and what to do, without the SDK's internals.
- A tour GIF, a "why not the AWS console or the AWS CLI" section, SECURITY.md and the license file.
- `iam-policy.json` also denies batch and history reads of secrets, parameters, object versions and table items.
- The install steps say which installer fits your system, and how to open it the first time while the builds are not signed with a developer certificate.
- Building sprawlr from source needs Rust 1.94.1 and Node 22 or newer, the versions its dependencies already required.

## 0.1.0 (2026-11-25)

The first release, with installers for macOS (Apple silicon and Intel), Windows and Linux.

- **Map:** apps grouped from tags, CloudFormation stacks, naming and connections. VPCs are drawn as territories, and environments work as a filter. Every connection carries its evidence: seen in traffic, configured, or only allowed by IAM.
- **Flows:** request and event paths, found from their entry points. Each flow shows its runs, errors and wait time, and where it breaks first.
- **What needs attention:** where errors start, what saturates first, queues that can lose messages, and shared dependencies.
- **Bottlenecks and what-if:** each resource's busiest hour against its limit, and a traffic slider.
- **Why it fails:** opt-in error patterns from CloudWatch Logs Insights, masked and never stored raw.
- **IAM mapping:** workers you can't see inside are mapped from their roles' policies.
- **Probably not needed:** idle, orphaned and forgotten resources, with what they cost a month.
- **What changed since the last scan:** a comparison with the previous scan of the same account.
- **Tray:** status from the menu bar or the system tray. Background refresh and notifications are off by default.
- **Documentation:** a Markdown page per app, with Mermaid diagrams.
- **CLI and MCP server:** the same answers for scripts and AI assistants. The MCP server has 11 tools, including `what_changed`.
- **Web demo:** a fictional account at <https://gonzaloan.github.io/sprawlr/>.
