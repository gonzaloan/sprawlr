# Draw a service and get the code to deploy it

Status: Built · Owner: gonzaloan · Date: 2026-11-28

## Problem

Before a team builds a new service, someone sketches it: an API in front of a function, a queue, a table, a topic that tells another function. The sketch lives in a whiteboard or a diagram tool, and turning it into code means writing every resource by hand, plus the parts nobody draws: an IAM role per function with the least permissions for what it touches, environment variables that point at each queue and table, event source mappings, subscriptions, permissions for one service to call another. Those parts are where mistakes and over-broad policies come from.

## Outcome

On the same canvas sprawlr uses to explain an account, a person draws a serverless service and gets a Terraform project (awscc provider) and a CloudFormation template that deploy it, with what the drawing implies already wired:
- each function gets its own role, allowed exactly what its connections need;
- each connection to a queue, topic, bus, table or bucket becomes an environment variable that refers to it;
- a queue or topic that delivers to a function gets the mapping or subscription and the permission that make it work.
- a queue that delivers to a function gets one dead-letter queue (after 5 tries, kept 14 days, its name free however it is written) and a visibility timeout six times the function's, as AWS recommends: the code passes the checks sprawlr runs on an account.

The person can also start from an app that already runs: its serverless parts become the starting drawing.

## Scope

**In:**
- **A "Design a service" place** (`#/design`), in the rail right under "Whole account". The canvas draws the design the way it draws an account: AWS Cloud, the region, the components, the connections.
- **Seven kinds of component**, those that need no network to deploy:
  - API Gateway (HTTP);
  - Lambda function;
  - SQS queue;
  - SNS topic;
  - EventBridge event bus;
  - DynamoDB table;
  - S3 bucket.
- **Connections**, with the verbs the account view uses.
  - Each pair offers only the verbs that mean something for it. For example, a function "writes" a table, a queue "delivers to" a function, and an API "routes to" a function.
  - A connection the generator cannot turn into code is refused, with the reason.
- **A panel to draw with:**
  - add a component (kind and name);
  - connect two components;
  - rename or remove either;
  - start over, or start from an app of the account.

  The design is kept in this browser until it is cleared.
- **The code**, written by `sprawlr-iac` from the design:
  - one resource per component;
  - an IAM role per function, with `AWSLambdaBasicExecutionRole` and one inline statement per connection;
  - environment variables that refer to what a function talks to;
  - event source mappings (queue → function), subscriptions (topic → function, topic → queue, with the queue's policy), an EventBridge rule (bus → function), and Lambda permissions for API Gateway, SNS and EventBridge;
  - its code in its own folder, `functions/<name>/` (`index.mjs`, or `index.py` in Python): a handler that names what the function finds in its environment and says it isn't written yet. It answers 501 when only an API calls it and fails otherwise, so nothing takes it as done and a queue keeps its messages. It never logs the event, which can hold personal data. CloudFormation points `Code` at the folder for `aws cloudformation package`; Terraform zips it (`archive`) and uploads it (`aws`, since Cloud Control writes no S3 object) to a bucket of its own, keyed by the zip's hash so a change deploys again. Saving the code again into the same folder never replaces or removes these files;
  - what the drawing leaves open, said in the README under "Before you rely on it": an API anyone can call, a dead-letter queue nobody is told about, what a topic or a bus delivers being lost after three tries, data with no recovery, logs kept for ever;
  - a `Name` and a `service` tag on every component drawn, and the names AWS gives them as outputs, the APIs' URLs first.
  - a README that says what was generated, what each connection became, and how to deploy (`terraform init && terraform apply`, or `aws cloudformation deploy … --capabilities CAPABILITY_IAM`).
- **Where it runs:**
  - in the desktop app, which shows the files and writes them to a folder;
  - with `sprawlr design --in design.json --out folder`;
  - in the web demo, which runs the same generator in the page (`crates/sprawlr-wasm`, compiled to WebAssembly), shows the files and downloads them as one .zip;

**Out (and why):**
- **Anything that needs a network** (ALB, ECS, RDS, EC2, VPCs and subnets). Generating a VPC that is safe to deploy is its own feature.
- **S3 event notifications.** A bucket that notifies a queue or function makes the template circular unless it is split, which is too much for a first version.
- **Editing generated code, or importing it back into a drawing.** The drawing is the source and the code is regenerated.
- **Moving tiles by hand.** The layout is the same automatic one as the account view.

## Experience

1. In the rail, under "Whole account", the person picks **Design a service**. An empty AWS Cloud with a region, and the panel: "Add a component".
2. They add "orders-api" (API Gateway), "create-order" (Lambda function), "orders" (DynamoDB table) and "order-events" (SNS topic). Each appears in the region as it is added.
3. They connect orders-api → routes to → create-order, create-order → writes → orders, create-order → publishes to → order-events. Lines appear with the same styles as the account view.
4. **Code** shows the files:
   - the Terraform with `awscc_lambda_function.create_order`, its role allowed `dynamodb:PutItem`… on the table and `sns:Publish` on the topic;
   - the CloudFormation template.

   In the desktop app, **Save to a folder** writes them.
5. **Start from an app:** choosing billing ("billing, 4 of its 5 parts") turns its serverless parts and their connections into a design, which the person then changes. Only an app a drawing keeps more of than it leaves out, with at least one connection drawn, is offered ("all its parts" when it keeps them all): checkout, whose API, load balancer and database a design can't hold, would start as a few disconnected pieces that read as the app. The note after starting says what came from other apps and why ("checkout-order-events, from checkout (it delivers to InvoiceProcessor)"), new ones of the drawing's own when deployed, and what it can't draw and why ("MonthlyClose (Step Functions state machines can't be drawn yet)", "api.stripe.com (outside your AWS account)").

States:
- **Empty:** the canvas says "Add a component in the panel to start: an API, a function, a queue, a table…"
- **A component no connection uses:** generated on its own.
- **Web demo:** the code is written in the page, as in the desktop app: the files show as the drawing changes, and **Download the code** saves them as a .zip, in a folder named after the service. No server is involved: the generator is `crates/sprawlr-iac` compiled to WebAssembly with three plain exports (`alloc`, `dealloc`, `design_code`, JSON in and out), fetched the first time a design needs it. A drawing labels every line, so its rows are set further apart than the account's (72 instead of 36) for a label and the arrow under it; a component just added is picked, so connecting it is next. After Connect, the next connection waits behind "Connect another…", so a second press never draws a line nobody chose; the other end of the connection offered is lit on the diagram, and "Why not" names the components a rule keeps out.

## Design

- **Domain (`sprawlr-iac::design`, pure):**
  - `Design { name, region, components, connections }`, with serde for the frontend and the CLI;
  - `plan_design(design, date) -> Export`: the same plan the export renders, with resources the design implies added and every reference a `Ref`;
  - `files(design, date)`: the README, the Terraform and the CloudFormation, without the import files an export writes. `Val::Join` is added for ARNs built from a reference (`${bucket_arn}/*`).
- **Frontend domain (`app/src/domain/design.ts`):**
  - the kinds, the verbs each pair allows, and validation;
  - `designSnapshot(design)`, so the canvas draws a design like an account;
  - `designFrom(ix, app)`.
- **Use case (`sprawlr-app`):** `design_code(design, date)`. **Drivers:** the Tauri commands `design_code` and `save_design_code` (using `sprawlr-fs::write_export`), and the CLI `design`.
- **Snapshot contract:** unchanged. A design is not a snapshot; the frontend draws it as one.
- **Costs, permissions, privacy:** no AWS call. Nothing leaves the machine.

## Acceptance criteria

- [x] Given an API that routes to a function that writes a table, then:
  - the function has a role allowing exactly the table's item actions on the table's ARN, plus basic logging;
  - the function has an environment variable with the table's name as a reference;
  - API Gateway may invoke the function.
- [x] Given a queue that delivers to a function, then an event source mapping and the receive permissions on that queue are generated.
- [x] Given a topic that delivers to a queue, then a subscription and a queue policy allowing that topic are generated.
- [x] Given the same design twice, then the files are byte for byte the same.
- [x] Given the generated Terraform, then `terraform validate` passes with the awscc provider.
- [x] Given a connection the generator doesn't support (a table that writes a function), then it can't be drawn, and the panel says why.
- [x] Given billing, when the person starts from it, then its Lambda functions, queues, topics, tables and buckets, and their connections, are the design, offered as "billing, 4 of its 5 parts"; checkout, which a drawing keeps 3 of 7 parts of, isn't offered.

## What was decided while building it

- **An API routes to one function.** Quick create sends every route to its target, so a second "routes to" from the same API is refused with that reason.
- **Least privilege goes past the role.** API Gateway may invoke its function only from that API (`SourceArn` built with the account read from the function's ARN, since the awscc provider has no caller identity). A queue that topics deliver to gets one policy that lets in those topics, and only them: two policies on one queue would overwrite each other.
- **Only what holds data outlives the stack.** Tables and buckets keep `DeletionPolicy: Retain`; everything else is deleted with the stack, so deploying again doesn't find its names taken.
- **Variable names don't repeat what a name says:** `orders-table` gives `ORDERS_TABLE`, `emails-queue` gives `EMAILS_QUEUE_URL`. Two that would collide get `_2`.
- **Starting from an app** takes its Lambda functions, queues, topics, event buses, tables, buckets and HTTP APIs (REST and WebSocket APIs are left out) in the environment shown, what they talk to of the same kinds (a shared bus, another app's consumer), and the connections the scan saw or configuration declares; connections only IAM allows are left out.
- **The code updates as the drawing changes**, in the desktop app and on the web, so the person sees what each line becomes.
- **The panel edits what is picked on the diagram**, after a UX review found it repeated the diagram as lists and buried the code:
  - nothing picked: add a component, then the code;
  - a component picked: rename it, remove it, its connections, and "connect to" offering only what it can still connect to (reads or writes is asked, never guessed);
  - a line picked: what it stands for, to remove, and the other way it could join the two ("It also reads it", "It only reads it").
- **Dragging from one component to another connects them**, as people try first. While the line is out, what it can reach stays lit and the pointer says what dropping it draws ("create-user writes users") or why it can't. It draws the likeliest way there is, in the only direction there is when the drag starts at the other end, and opens the line's card with the other verb one click away. A finger moves the diagram instead; the panel's list connects by touch and by keyboard. Escape lets the line go.
- **What nothing is connected to is said over the code**, without holding the code back: "avatars isn't connected to anything yet: the code creates it, and nothing uses it."
- **Losing work is undone, not confirmed:** removing, clearing and starting from an app say what they did, with Undo. The steps back are kept while the app stays open, through a look at the account.
- **Starting from an app names what was left out** (what needs a network) and says that AWS names what the code creates, so it deploys beside what runs now (an event bus keeps its name).
- **The README shows the least privilege instead of claiming it:** each function's actions and what they apply to, its variables, and a "Decided for you" list (runtime, table key, bucket names, batch size, rules that match every event, what `DeletionPolicy` covers). Each API's URL is an output in both formats.
- **While designing, the top bar keeps only what is about the app** (the account menu, Back and Forward, getting sprawlr): Find, environments, What needs attention and Export read the account, so they step aside.
- **A component's connections never include one that would make the design one the generator refuses** (a loop, a second route from an API), and is one list of what can connect into the picked component and what it can connect to, each a sentence that says which way and what it does ("orders-api routes to create-order", "create-order reads orders", "create-order sends to retries"), so the direction and reads or writes are chosen, never guessed. The likeliest is shown first and Connect draws it, so reading through the list never draws a line; with one way open, the sentence and Connect are all there is. The likeliest is, in order: a queue, topic or bus still waiting for a consumer; the component added last, since a service is drawn in the order it runs; what comes in before what goes out; and the first writer of a store before a reader. So adding an API and then a function offers "orders-api routes to create-order" on the function, a function added after a queue offers "order-jobs delivers to process-order", and a table added after it "process-order writes orders". With both ways open, the list is in two groups, "Into X" and "From X", the likeliest's first. A function sends to a queue, as SQS says, and publishes to a topic or a bus.
- **When a rule leaves a component nothing to connect to, the rule is the message** ("Not process-order: An API routes to one function here…"), not the general sentence. Starting from an app lists the apps that redraw best first, each with how many of its parts it keeps, and its note goes once the drawing is replaced.
- **What the connections leave out because of a rule, either way, is one click away under them** ("Why not send-email": "Not to send-email: An API routes to one function here: every route goes to it."; on create-order, "Not from send-email: … would invoke itself without end"), so a component of the right kind is never missing without a reason, and the reasons don't crowd the list.
- **The drawing is framed again whenever its shape changes** (a component or a connection added or removed, another start), not on a rename. Once the person has moved or zoomed the diagram, their zoom stays: it slides only as far as shows what changed, and is framed again only when that does not fit.
- **Rules on a bus take only the events of the other functions drawn publishing to it**, which set `Source` from their `EVENT_SOURCE` variable, so no event comes back to the function that published it; a function alone publishing to a bus that delivers to it is refused. So is any drawing where functions would invoke each other without end, through what they invoke or what they send to queues, topics and buses: the panel names the cycle ("create-order → audit → create-order"). Lambda's own recursion detection doesn't cover EventBridge, so the drawing has to. A rule on a bus no drawn function publishes to takes every event, and the README says so.
- **The panel and the generator answer alike:** `crates/sprawlr-iac/tests/design-checks.json` holds designs and the error each must give, checked by a Rust test and a vitest one. The generator's own error, if any, is what the panel shows.
- **The folder of code keeps `design.json`**, so `sprawlr design` writes it again from the drawing.
- **Save to a folder writes into a folder named after the service inside the one picked** (a repo, ~/Documents): nothing else there is touched, and saving again writes over what sprawlr wrote. Picking that folder itself, or one sprawlr wrote before, writes there instead of nesting another. A refusal shows next to the button.
- **The service's name and region come first**, above the code they name, on the web as in the desktop app.
- **The panel is 590px wide while drawing**, so the code reads, in a window of 1280px or more; in a smaller one it is as wide as any other panel, since the drawing needs that room more. The button that saves the code stays at the foot of the panel, with how many resources it creates or what is still missing. The README is a tab beside the code and opens on the commands, and the file shown can be copied. `design.json` and `.gitignore` go in the download and are not listed. It opens on the main Terraform file, not the README. "Add a component" is always at the top, so what is added shows up at once in the picked component's connections. Name fields add no capital letter, correction or spell check (macOS adds them otherwise), so a name is what was typed.
- **The code says where it came from** through the export's origin (`Origin::Design`), not a scope: a design imports nothing, and keeps only tables and buckets when its stack is deleted.
- `terraform validate` passed with awscc 1.111.0 on a design with every kind and connection; it found that awscc takes a table's `KeySchema` as a JSON string, now written that way in account exports too. With the tags, outputs, runtimes, point-in-time recovery and versioning added after that, it passed again with awscc 1.112.0, and the CloudFormation passed cfn-lint. CI runs `terraform validate` and cfn-lint on the examples in each pull request.
- **A function, a table and a bucket have settings:** runtime (Node.js 24 or 22, Python 3.14, 3.13 or 3.12), memory and timeout; a key and a sort key, each a string, a number or binary, and point-in-time recovery; and keeping old versions. The table's card and the README say to settle its key before the first deploy: to change it later, AWS makes the table again, empty. A function's code names the key of each table it uses. Without any, what the README says it decided applies. A queue's visibility timeout is six times the timeout of its slowest function. Both sides answer alike (`settings.rs`, `designSettings.ts`), held by `design-settings.json` and `design-checks.json`.
- **What comes next is what is in sight:** a component just added shows the connection it most likely needs, one click away, before its settings, also in a 1100×720 window. What the drawing is for is said only while it is empty, and that a component isn't connected only once its card is closed.
- **Starting from an app keeps those settings**, so a function that runs 60 seconds and 1 GB today isn't redrawn with 10 seconds and 128 MB. The note names what can't be copied: each function's code, and its own variables by name, never their values. A runtime the drawing doesn't offer becomes one it does, and the note says so.
- **A component can be dragged from the palette** onto the diagram, or onto a component to connect the two by the likeliest way; the pointer says what dropping it draws. It is named after where it lands ("create-order writes it"), with its name selected to type another. A click still adds one.
- **An app's panel starts a drawing from it** ("Design from billing"), offered for the same apps as the panel's list. It replaces the drawing there was and says so ("Started from billing, in place of your drawing"), next to Undo. The drawing keeps each table's key, which the scan reads with the rest of the table. For a scan from before it did, the note says it is `id` until changed.
- **What to know before using the code is over it, a sentence each,** and in its README: what isn't connected to anything, a queue, a topic or a bus nothing takes from, a function that may run longer than the 30 seconds an HTTP API waits, and an API open to anyone. The README says how many resources the Terraform plan adds, counting the bucket and the objects that hold the functions' code.
- **What is picked on the diagram is in view in the panel:** scrolled down to the code, it goes back up to the component's card.

## Open questions

- Whether a design should be shareable as a link (the design in the URL).
