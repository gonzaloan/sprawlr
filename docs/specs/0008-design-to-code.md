# Draw a service and get the code to deploy it

Status: Built · Owner: gonzaloan · Date: 2026-11-28

## Problem

Before a team builds a new service, someone sketches it: an API in front of a function, a queue, a table, a topic that tells another function. The sketch lives in a whiteboard or a diagram tool, and turning it into code means writing every resource by hand, plus the parts nobody draws: an IAM role per function with the least permissions for what it touches, environment variables that point at each queue and table, event source mappings, subscriptions, permissions for one service to call another. Those parts are where mistakes and over-broad policies come from.

## Outcome

On the same canvas sprawlr uses to explain an account, a person draws a serverless service and gets a Terraform project (awscc provider) and a CloudFormation template that deploy it, with what the drawing implies already wired:
- each function gets its own role, allowed exactly what its connections need;
- each connection to a queue, topic, bus, table or bucket becomes an environment variable that refers to it;
- a queue or topic that delivers to a function gets the mapping or subscription and the permission that make it work.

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
  - a stub handler inline, so the stack deploys and the person replaces the code;
  - a README that says what was generated, what each connection became, and how to deploy (`terraform init && terraform apply`, or `aws cloudformation deploy … --capabilities CAPABILITY_IAM`).
- **Where it runs:**
  - in the desktop app, which shows the files and writes them to a folder;
  - with `sprawlr design --in design.json --out folder`;
  - in the web demo, which can draw and download the design, and says the code is written by the desktop app or the CLI.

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
5. **Start from an app:** choosing checkout turns its serverless parts and their connections into a design, which the person then changes.

States:
- **Empty:** the canvas says "Add a component in the panel to start: an API, a function, a queue, a table…"
- **A component no connection uses:** generated on its own.
- **Web demo:** the panel says the desktop app and `sprawlr design` write the code, with a link to what they write (`examples/demo-design`). Code shows "Download the design, then write its code with the command below", the command, and the download button.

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
- [x] Given checkout, when the person starts from it, then its Lambda functions, queues, topics, tables and buckets, and their connections, are the design.

## What was decided while building it

- **An API routes to one function.** Quick create sends every route to its target, so a second "routes to" from the same API is refused with that reason.
- **Least privilege goes past the role.** API Gateway may invoke its function only from that API (`SourceArn` built with the account read from the function's ARN, since the awscc provider has no caller identity). A queue that topics deliver to gets one policy that lets in those topics, and only them: two policies on one queue would overwrite each other.
- **Only what holds data outlives the stack.** Tables and buckets keep `DeletionPolicy: Retain`; everything else is deleted with the stack, so deploying again doesn't find its names taken.
- **Variable names don't repeat what a name says:** `orders-table` gives `ORDERS_TABLE`, `emails-queue` gives `EMAILS_QUEUE_URL`. Two that would collide get `_2`.
- **Starting from an app** takes its Lambda functions, queues, topics, event buses, tables, buckets and HTTP APIs (REST and WebSocket APIs are left out) in the environment shown, what they talk to of the same kinds (a shared bus, another app's consumer), and the connections the scan saw or configuration declares; connections only IAM allows are left out.
- **The code updates as the drawing changes** in the desktop app, so the person sees what each line becomes.
- **The panel edits what is picked on the diagram**, after a UX review found it repeated the diagram as lists and buried the code:
  - nothing picked: add a component, then the code;
  - a component picked: rename it, remove it, its connections, and "connect to" offering only what it can still connect to (reads or writes is asked, never guessed);
  - a line picked: what it stands for, to remove.
- **Losing work is undone, not confirmed:** removing, clearing and starting from an app say what they did, with Undo.
- **Starting from an app names what was left out** (what needs a network) and warns that the names are the ones running now.
- **The README shows the least privilege instead of claiming it:** each function's actions and what they apply to, its variables, and a "Decided for you" list (runtime, table key, bucket names, batch size, rules that match every event, what `DeletionPolicy` covers). Each API's URL is an output in both formats.
- **While designing, the top bar keeps only what is about the app** (the account menu, Back and Forward, getting sprawlr): Find, environments, What needs attention and Export read the account, so they step aside.
- **"Connect to" never offers a connection that would make the design one the generator refuses** (a loop, a second route from an API), and starts empty: each option says what it does ("publishes to order-events"), and reads or writes is asked.
- **Rules on a bus take only the events of the other functions drawn publishing to it**, which set `Source` from their `EVENT_SOURCE` variable, so no event comes back to the function that published it; a function alone publishing to a bus that delivers to it is refused. So is any drawing where functions would invoke each other without end, through what they invoke or what they send to queues, topics and buses: the panel names the cycle ("create-order → audit → create-order"). Lambda's own recursion detection doesn't cover EventBridge, so the drawing has to. A rule on a bus no drawn function publishes to takes every event, and the README says so.
- **The panel and the generator answer alike:** `crates/sprawlr-iac/tests/design-checks.json` holds designs and the error each must give, checked by a Rust test and a vitest one. In the desktop app the generator's own error, if any, is what the panel shows.
- **The folder of code keeps `design.json`**, so `sprawlr design` writes it again from the drawing.
- **Save to a folder writes into a folder named after the service inside the one picked** (a repo, ~/Documents): nothing else there is touched, and saving again writes over what sprawlr wrote. Picking that folder itself, or one sprawlr wrote before, writes there instead of nesting another. A refusal shows next to the button.
- **The panel is 600px wide while drawing**, so the code reads; it opens on the main Terraform file, not the README. "Add a component" is always at the top, so what is added shows up at once in the picked component's "Connect to". Name fields add no capital letter, correction or spell check (macOS adds them otherwise), so a name is what was typed.
- **The code says where it came from** through the export's origin (`Origin::Design`), not a scope: a design imports nothing, and keeps only tables and buckets when its stack is deleted.
- `terraform validate` passes with awscc 1.111.0 on a design with every kind and connection; it found that awscc takes a table's `KeySchema` as a JSON string, now written that way in account exports too.

## Open questions

- Which runtime the stub handler should use when the person has a preference. It is Node.js until someone asks.
- Whether a design should be shareable as a link (the design in the URL).
