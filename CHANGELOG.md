# Changelog

Notable changes to sprawlr. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

## 0.2.0 (2026-12-24)

One diagram for the whole account, code from it, and a way to design a service. Update `iam-policy.json` if you use it: see Permissions below.

### New

- **One diagram** replaces the Map and Architecture tabs. It is drawn the way AWS diagrams are: the internet, the region, each VPC with its subnets, and the services outside them. An account with no VPC, or a big one whose network would pile different apps together, is drawn by app instead, a box each, and opens whole as a map of them.
- **Flows on the diagram:** a flow you choose numbers its steps along its lines, matching the list beside it, which says where errors start and what reaches its limit first.
- **A panel for everything you click.** A component says what it does in a sentence, then what needs attention, its last 24 hours and the secrets and keys it uses. A line says how sprawlr knows the connection.
- **Logs and Open in AWS:** a component's panel opens its log group in CloudWatch and its page in the AWS console. "Read its errors" reads the error patterns of that component alone, without scanning again; it says what that bills before you click.
- **Export as code:** the whole account or one app as Terraform and CloudFormation, written from each resource's live configuration, with an import for each resource, so `terraform plan` checks the code against the account. Values that could be secrets become inputs you fill in. Also `sprawlr export`.
- **Design a service:** draw it with API Gateway, Lambda, SQS, SNS, EventBridge, DynamoDB and S3, or start from an app you have, and get the Terraform and CloudFormation that deploy it. Drag a component in from the panel, onto another to connect it, or from one to another. Roles, permissions, dead-letter queues, tags, outputs and environment variables are wired from the drawing. Choose each function's runtime (Node.js or Python), memory and timeout, and each table's key; one started from an app keeps the ones it has. Each function gets a folder for your code, and the README says what to settle before you rely on it. Also `sprawlr design`, and in the web demo.
- **More to act on:** a role with full access to everything, a Lambda runtime AWS no longer patches, and the first component of each flow to reach its limit.
- **A new look,** in light and dark, following your system. Each kind of component has its own icon.

### Better

- The first thing to act on now is one line over the diagram. The rest is one click away.
- What needs attention says what to do about each thing to act on now, in a sentence. Opening it says why.
- Opening something lights it and what it talks to, and never rearranges the diagram. Escape, Back and Forward return to where you were, and in the web demo every place has a URL.
- Closing what you found or followed into another environment goes back to what you were looking at, in the environment you were in. Going back to a panel lands where you left it: the same scroll, the same folds. Escape, the named way back and the browser's Back always agree.
- An error that starts somewhere says what to check first when its message names a usual cause (a connection pool, a timeout, a missing permission), what share of the traffic it is, whether it is new since the last scan, whether it all came in the hours before the scan, and which setting changed on what it is about.
- Following a link from one component to another names the way back to the first, one after another; × closes them all. The diagram can no longer be dragged out of sight, and pointing at a component with a red or amber dot says why.
- A flow can be followed component by component: each says which step reaches it ("Step 3 of 14"), with the previous and the next in the list a click away. An app's panel lists its components and who else it talks to, and a component's panel opens its app.
- The diagram fits the window again when its size changes, unless you have moved it, and uses the room beside the legend, so names read larger.
- Something said of many components ("no dead-letter queue") is said once in What needs attention, with the rest folded under it.
- Opening a flow on a big account answers at once in the desktop app, where it used to stall for seconds.
- "Show what breaks" also says which flows stop and which go on without it, and works for the APIs you call. It no longer counts what goes on working: a queue without its dead-letter queue, a bucket without who hears of its files, or a function something else runs when one of its queues fails. The docs and the MCP server say the same. What only IAM allows to use it is said apart: it might stop.
- Configuration shows what the same component has in another environment wherever it differs: "Desired tasks 4, dev: 1".
- The components a panel's sentence names open with a click, and stay in view beside the panel. Switching environment and back finds the diagram where you left it.
- Nothing in use is called unused: what has activity never is, nor a topic or a function that alarms notify, or a dead-letter queue, for being quiet. Neither is a database with connections open or a container service at work, even when nothing is seen talking to it. A refresh forgets an alarm you deleted and the load of what you stopped.
- A component's errors in logs come right under what to act on. A flow says how many of the error lines its most common message is, and which setting changed there since the last scan.
- "Show what breaks" also names what goes on working with nothing more to do, such as the function behind a queue nobody fills any more.
- A resource being shared by several flows is no longer an item of its own: it asked nothing of you. Its panel names the flows, and a database in a single availability zone is still said.
- A permission is no longer called unused on a table, a bucket or a queue that the component's variables or traces name: they say which one it uses, not whether it reads or writes there, and removing it could break it. When that resource is in another environment, the finding says the component is pointed there. The app's last scan, and those the CLI and the MCP server read, are corrected without scanning again.
- "Resolved" is no longer said of errors that sprawlr now traces further in.
- Every place can be reached from the keyboard, and the web demo fits a phone.
- Probably not needed has its own place in the menu and covers the whole account. It is grouped by kind and says which app each resource belongs to.
- "Act now", "Plan for it" and "Good to know" mean the same in the tray, the list and every panel. The tray counts the whole account, and "See all" opens that same list.
- Switching between Prod and Dev keeps the app, flow or component you have open, and is offered only when an app runs in more than one environment.
- With nothing urgent, What needs attention says so and shows what is good to know, instead of an empty panel.
- An alarm that starts firing is told once in what changed, not three times.
- A scan says how old it is. An update of sprawlr is not told as a change of your account.
- Apps are guessed better: resources named after a tagged app or a CloudFormation stack join it, and a domain such as `example.dev` is no longer read as an environment.
- When AWS limits how fast resources can be read, a scan slows down and tries again instead of leaving them half-read.

### Removed

- The Documentation view: Export writes it.
- The Capacity lens and its traffic slider: what reaches its limit first, and at what traffic, is in What needs attention and in each panel.
- "Reachable from the internet" as a finding: the diagram draws it.
- "Show as JSON" in a panel: every setting reads in words. `sprawlr scan --out` writes the whole scan as JSON.

### Permissions

- `iam-policy.json` adds `kms:ListAliases`, to name keys, and the optional `OptionalExport` statement, for Export. It also denies batch and history reads of secrets, parameters, object versions and table items.
- Building from source needs Rust 1.94.1 and Node 22 or newer.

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
