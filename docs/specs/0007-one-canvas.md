# Read the account like an AWS architecture diagram

Status: Built · Owner: gonzaloan · Date: 2026-11-28

## Problem

Someone who knows AWS architecture opened sprawlr and had to learn sprawlr before reading their account:
- The same system was drawn twice. **Map** was a graph of apps as blocks and **Architecture** the AWS-style picture, so the reader had to choose which one to think in.
- Flows lived apart from both: a numbered list in a side panel and a small tree on the Map, never on the architecture picture.
- Before the diagram there were five controls: Map, Architecture and Documentation; Health and Capacity; IAM permissions; All connections; and the environment switch.
- Three fixed columns squeezed the diagram. In a half-screen window it couldn't be read.

## Outcome

sprawlr opens on one diagram of the account, drawn the way AWS architecture diagrams are. Anyone who reads those diagrams can use sprawlr without being told how:
- A flow is numbered steps on that diagram: 1, 2, 3 on the arrows, the rest faded, as in AWS reference architectures.
- An app is a highlight on the diagram, not another view.
- A click on a component or a line opens one panel that explains it.
- Nothing on screen is there unless it earns its place.

## Scope

**In:**
- **One canvas.** The whole account, an app, a flow and what is probably not needed are the same diagram, lit differently. Each has a URL, so Back, Forward and links work.
- **Containers, the AWS way, top to bottom:**
  - the internet first;
  - the AWS Cloud (the account), with CloudFront and Route 53 inside it but outside any region;
  - each region, dashed;
  - each VPC, with its subnet tiers: Public, Private, or "Subnets" when the tier can't be read, as spec 0005 reads it. A tier names its zones.
  - Whatever runs in a VPC with subnets the scan didn't read goes in a "Subnets not read" box: AWS puts everything in a VPC in a subnet.
  - The services outside any VPC sit in the region, and services outside AWS at the bottom.

  Top to bottom also keeps a whole account about half as wide as left to right. The demo reads at zoom 0.70 in a 1440×900 window, against 0.44.
- **Components:**
  - one tile each, with sprawlr's mark coloured by what the component does and its name;
  - a zone chip ("Multi-AZ", "2 AZs");
  - a dot for what to act on now (red) or plan for (amber);
  - a "New" or "Changed" chip when the last scan comparison says so.

  The kind, the evidence and the rest are in the panel and the tooltip.
- **Not drawn as tiles:** IAM roles, KMS keys and secrets. They are how a component is set up, so its panel names them. Find still finds them and lights the components that use them.
- **Lines:**
  - One per pair of components, drawn in the direction work moves: a queue or topic delivers to its consumer. Each line leaves its own port at the bottom of a tile and arrives at its own at the top, so lines never share a stretch.
  - Solid when the caller waits for the answer, dashed when it happens later.
  - A connection only IAM allows is dotted, and never shares a line with a configured one. Components known only from IAM always show theirs, and the legend turns on all of them.
  - Lines keep a readable width at any zoom, and so do the signals on tiles (New, Changed, Multi-AZ, the priority dot). Picking a component labels its lines; pointing at one doesn't relight the diagram, which kept it flickering and sliding under the cursor.
  - The account opens framed on the internet and the AWS Cloud (zoom about 0.67 at 1440x900); third parties around it are a pan away. Picking a place in the rail always frames it, even the one on screen; it never closes it (× and Escape do). The zoom controls sit beside the panel, never under it. Routes stay orthogonal up to six bends, so a line goes around the boxes it doesn't belong to; a line that has to climb back up is a curve, since as a dashed rectangle it would read as a group. The legend is one line: the three kinds of line, what red and amber mean (act now, plan for it) and Show all. A flow's dot means the same in the rail and in its app's panel.
  - A click on a line opens how sprawlr knows it (each connection with its evidence and sources) and the flows that travel it.
- **Flows:**
  - Choosing one in the rail numbers its steps on the arrows in reading order: the internet's request first, then what answers the caller, then the background, then later still. Each number sits where its arrow leaves its source, as AWS reference architectures place them. Everything else fades, and the view frames the flow.
  - In the rail, a flow's dot is red when its caller sees errors and amber when they stay in the background.
  - The panel lists the same steps, grouped, and says where errors start, whether the caller sees them, and which component reaches its limit first. A step that lands on errors carries them, on the list and on its arrow.
  - Pointing at a step marks its arrow; clicking it opens that component, with a way back to the steps.
- **Apps:** choosing one lights its components, and more softly what they talk to. Its panel lists its flows, what needs attention in it, and Export as code.
- **What needs attention:** one list of insights and findings for the environment and app shown, without repeats. Pointing at an item lights what it is about, without moving the diagram. An app in the rail is marked the way its components are: red when something is to act on now, amber when only to plan for; the count in the top bar is always the environment's. What needs attention opens over a flow or Probably not needed too, and its button closes it again. A component or line opened from a list says where closing goes back to ("← What needs attention", "← Steps of …", "← checkout"). Probably not needed is a card right after what to act on now: urgency first, then money to save. A line clicked while a component is open opens how sprawlr knows it, with "← the component" to go back; Escape closes a line's panel first, then the component, then what needs attention, then the flow or app. The × of a component opened from a list closes both. Container labels (Region, VPC, subnets) keep a readable size at any zoom; their details (account, CIDR, zones) are their tooltip.
  - The diagram never unmounts once drawn: while a group opens or a filter changes, the last layout stays on screen, so a click never flashes "Drawing…" or resets the zoom. A group opens only for a flow or a selection that needs one of its members.
  - What the pointer lit in a list is let go when the place, the selection or the list changes. Switching environment closes a flow or an app the other environment doesn't have. A flow or Probably not needed opened from What needs attention offers "← What needs attention". A curve that cuts across boxes stays faint until it is lit. Escape in a dialog only closes the dialog.
  - **One rule for the camera.** Opening a component from far out brings it and its neighbours close enough to read, whether from the diagram, a list, a panel's link or Find; closing it goes back to the view before, unless the person moved the diagram meanwhile. The frame button (beside the zoom buttons) frames what the person is looking at, beside the panel and above the legend, not everything. What needs attention opened over the account frames it beside the list, once.
  - A component picked outside what a flow, an app or Probably not needed lights is lit itself, so it never opens dimmed; closing it relights the place. Pointing at an item of a list lights what it is about over anything, a flow included. "← What needs attention" returns to the list as it was, however many panels were opened and closed since. Probably not needed says which of its resources aren't on the diagram (an Elastic IP, a security group, a role). Probably not needed opens from it, with its resources lit.
- **Names wrap to two lines** instead of being cut. Opening a component while the diagram is zoomed far out brings it and its neighbours close enough to read; otherwise a selection never moves the diagram.
- **One panel on the right**, one at a time: a component, a line, a flow's steps, an app, what needs attention, or what is probably not needed. It overlays the canvas. When it opens over what it explains, the diagram slides, without zooming, to show it. Escape closes the component, then what needs attention, then the flow or app.
- **The component panel**, in the order someone asks:
  1. what it does here in a sentence, from its connections ("Behind checkout-alb. Writes checkout-orders-db."), saying so when only IAM knows it;
  2. its app and environment, with how they were inferred, where it runs and the flows it is part of;
  3. what needs attention;
  4. its configuration, including the secrets it reads and the keys that encrypt it, with tags folded;
  5. what uses it and what it uses;
  6. its last 24 hours;
  7. its permissions, folded.
- **Top bar:**
  - the account menu (scan, refresh health, open a snapshot, back to the demo), Back and Forward, Find (`/`), the environment switch (only when an app runs in more than one environment), What needs attention with its count, and Export (Documentation; Code for the whole account or an app);
  - while the demo is on screen, a button to scan your own account in the desktop app, or to get it on the web.
- **Big accounts:** more than six components of one kind in one container collapse into one tile ("12 Lambda functions") that carries their lines. Clicking it expands them, and so does a flow or a selection that needs one of them; once open, a group stays open.
- **Old links keep working:** `?tab=` is ignored and `#/resource/<id>` selects the resource.

**Out (and why):**
- **The Map's app-blocks view.** Its question, which apps talk to which, is answered by choosing an app on the canvas. Keeping it would leave two diagrams again.
- **The in-app Documentation view.** It repeated the diagram and the attention list as text and needed Mermaid in the app. Export writes the pages; the web demo links to the demo account's.
- **The Capacity lens and its traffic slider.** What saturates first, and at what traffic, is said where people look: What needs attention, each flow, each component.
- **Availability-zone columns inside a VPC.** They made one resource appear in several boxes. Zones go on the tier label, the zone chip and the panel.
- **The one-line summary of VPCs with nothing of the place in them.** It added text to the diagram for something that runs nothing.
- **AWS Architecture Icons.** Same reason as spec 0005: their terms don't say they can ship inside software.
- **Moving tiles by hand, or saving a layout.** The diagram is generated from the scan, like the docs.
- **Several flows at once.** Numbers from two flows on the same arrows can't be read.

## Design

- **Domain (`app/src/domain`, pure, with vitest):**
  - `canvas.ts`:
    - `canvasModel` builds the container tree (reusing `architecture.ts`), the tiles and groups, and one line per pair, with each way of talking keeping its own evidence;
    - `flowSteps` and `stageLabel` number and group a flow's steps;
    - `stepBadges`, `litBy`, `drawnFor` and `frameFor` say what each view lights and frames;
    - `connectionOf` says what a line stands for;
    - `tileSignals` gives each tile its urgency and change marks;
    - `flowsIn` and `unusedIn` keep flows and unused resources to the environment shown.
  - `attention.ts`: `attentionOf` merges insights and findings for an environment and an app.
  - `summary.ts`: `doesHere` writes the sentence; `setupOf` names secrets and keys.
  - `location.ts`: whereabouts without tabs, `stepBack` for Escape, and the old links.
- **Layout (`features/canvas/layout.ts`):** ELK layered top to bottom, with containers as compound nodes and orthogonal routes. It is deterministic for the same model.
- **UI:**
  - `features/canvas`: the view, tiles, lines, the flow steps panel, the line panel and the legend;
  - `features/shell`: the top bar, the rail and the menus;
  - `features/apps`: the app panel.
- **Removed:** `features/map`, `features/architecture`, `features/docs`, `features/flows`, the sidebar and trail, the Capacity lens, the Tauri `render_docs` command, `demo-docs.json`, `sprawlr docs --json`, and the Mermaid, marked and DOMPurify packages.
- **Snapshot contract:** unchanged.
- **Costs, permissions, privacy:** no new AWS call, permission or stored value.

## Acceptance criteria

- [x] Given the demo account, when sprawlr opens, then one diagram shows:
  - the internet on top;
  - the AWS Cloud with checkout-cdn outside the region;
  - us-east-1 with prod-vpc, holding Public subnets (checkout-alb) and Private subnets (checkout-api, reports-worker, checkout-orders-db), and search-products in "Subnets not read";
  - the services outside the VPC;
  - api.stripe.com outside the AWS Cloud.
- [x] Given the demo account, then no IAM role, KMS key or secret is drawn, and checkout-api's panel names the secret it reads and the role it runs as.
- [x] Given "Web requests to checkout" is chosen, then its 14 arrows carry 1 to 14 in the panel's order, with 1 from the internet to checkout-cdn, and every component outside the flow is faded.
- [x] Given a flow's steps, when the person points at step 3, then the arrow from checkout-alb to checkout-api is marked; clicking it opens checkout-api with a way back to the steps.
- [x] Given billing is chosen, then its components are lit, what they talk to more softly, and its panel lists its flows and what needs attention in it.
- [x] Given seven Lambda functions in one container, then they show as one tile "7 Lambda functions" carrying their lines, and a flow through one of them opens the group.
- [x] Given a connection known only from IAM, then it is dotted, and it never rides on a configured line.
- [x] Given the same snapshot and environment twice, then the model, and so the layout, is the same.
- [x] Given `#/app/checkout?tab=architecture`, then the canvas opens with checkout chosen.
- [x] Given the panel opens over lit components, then the diagram slides to show them.
- [x] Given the keyboard only, then the person can reach a component, open its panel, close it with Escape, choose a flow and walk its steps.
- [x] Given the demo account in a 1440×900 window, when the whole account is framed, then the zoom is at least 0.6.

## Open questions

- Six as the threshold for collapsing a kind is a guess. Check it against a real account with more than 100 resources.
- OpenSearch domains aren't read by the scan beyond their inventory, so they land in "Subnets not read". Reading `VPCOptions.SubnetIds` would place them in their tier.
- Changes since the last scan could also show what was removed, as ghosts on the diagram.
