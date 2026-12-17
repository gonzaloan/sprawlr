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
  - Whatever runs in a VPC with subnets the scan didn't read goes in a "Subnet not known" box: AWS puts everything in a VPC in a subnet, and the box says which one is not known rather than guessing; its tooltip says why.
  - The services outside any VPC sit in the region, and services outside AWS at the bottom.

  Top to bottom also keeps a whole account about half as wide as left to right. The demo reads at zoom 0.70 in a 1440×900 window, against 0.44.
- **Components:**
  - one tile each, with sprawlr's mark coloured by what the component does and its name;
  - a zone chip ("Multi-AZ", "2 AZs");
  - a dot for what to act on now (red) or plan for (amber); a limit is to act on now when today's traffic is within a fifth of it (1.2×), and to plan for up to 3×;
  - a "New" or "Changed" chip when the last scan comparison says so.

  The kind, the evidence and the rest are in the panel and the tooltip.
- **Not drawn as tiles:** IAM roles, KMS keys and secrets. They are how a component is set up, so its panel names them. Find still finds them and lights the components that use them.
- **Lines:**
  - One per pair of components, drawn in the direction work moves: a queue or topic delivers to its consumer. Each line leaves its own port at the bottom of a tile and arrives at its own at the top, so lines never share a stretch.
  - Solid when the caller waits for the answer, dashed when it happens later.
  - A connection only IAM allows is dotted, and never shares a line with a configured one. Components known only from IAM always show theirs; a component's panel names the rest.
  - Lines keep a readable width at any zoom, and so do the signals on tiles (New, Changed, Multi-AZ, the priority dot). Picking a component labels its lines; pointing at one doesn't relight the diagram, which kept it flickering and sliding under the cursor.
  - The account opens framed on the internet, the AWS Cloud and the third parties it calls, none cut at an edge or under the legend. Picking a place in the rail always frames it, even the one on screen; it never closes it (× and Escape do). The zoom controls sit beside the panel, never under it. Routes stay orthogonal up to six bends, so a line goes around the boxes it doesn't belong to; a line that has to climb back up goes straight up, out of the top of its component (see below), and only where no clean way exists goes around the boxes, drawn with wide rounded corners and faded until lit, so it reads as a line, not as a dashed rectangle (a group). The legend is one line: the three kinds of line and what red and amber mean (act now, plan for it). Connections only IAM allows are drawn for components known from IAM alone; a component's panel lists the rest apart ("Allowed by IAM, not seen in use"), so no switch reflows the diagram. A flow's dot means the same in the rail and in its app's panel.
  - A click on a line opens how sprawlr knows it (each connection with its evidence and sources) and the flows that travel it.
- **Flows:**
  - Choosing one in the rail numbers its steps on the arrows in reading order: the internet's request first, then what answers the caller, then the background, then later still. Each number sits where its arrow leaves its source, as AWS reference architectures place them. Everything else fades, and the view frames the flow.
  - In the rail, a flow's dot is what What needs attention says of it: red when an item about how it runs is to act on now (its errors, the first of its components to reach its limit), amber when only to plan for, and its tooltip names those items. The flow's panel lists the other items to act on or plan for about its components that its steps don't already tell; what is only good to know stays in the list. An item about one flow marks only that flow; how a component is set up (a finding) is marked on the component, not on its flows.
  - The panel lists the same steps, grouped, and says where errors start, whether the caller sees them, and which component reaches its limit first. A step that lands on errors carries them, on the list and on its arrow.
  - Pointing at a step marks its arrow; clicking it opens that component, with a way back to the steps.
- **Apps:** choosing one lights its components, and more softly what they talk to. Its panel lists its flows, what needs attention in it, and Export as code.
- **What needs attention:** one list of insights and findings for the environment and app shown, without repeats. Pointing at an item lights what it is about, without moving the diagram. An app in the rail is marked the way its components are: red when something is to act on now, amber when only to plan for; the count in the top bar is always the environment's. What needs attention opens over a flow or Probably not needed too, and its button closes it again. A component or line opened from a list says where closing goes back to ("← What needs attention", "← Steps of …", "← checkout"). Probably not needed is a card after what to plan for: urgency first, then money to save. A line clicked while a component is open opens how sprawlr knows it, with "← the component" to go back; Escape closes a line's panel first, then the component, then what needs attention, then the flow or app; closing what was just opened goes Back in history, so Back never reopens it. The × of a panel closes that panel, as Escape does, whatever the panel (a component, a flow, an app, Probably not needed): a component opened from a list goes back to the list. Pointing at an item about something not drawn here leaves the diagram as it is. Container labels (Region, VPC, subnets) keep a readable size at any zoom; their details (account, CIDR, zones) are their tooltip.
  - The diagram never unmounts once drawn: while a group opens or a filter changes, the last layout stays on screen, so a click never flashes "Drawing…" or resets the zoom. A group opens only for a flow or a selection that needs one of its members.
  - What the pointer lit in a list is let go when the place, the selection or the list changes. Switching environment closes a flow or an app the other environment doesn't have. A flow or Probably not needed opened from What needs attention offers "← What needs attention". A line that climbs back up stays faint until it is lit. Escape in a dialog only closes the dialog.
  - **One rule for the camera.** Opening a component from far out brings it and its neighbours close enough to read (down to 0.6 to keep every neighbour beside the panel; alone at 0.8 when they don't fit), whether from the diagram, a list, a panel's link, Find, Back or Forward; closing it goes back to the view before, unless the person moved the diagram meanwhile. The frame button (beside the zoom buttons) frames what the person is looking at, beside the panel and above the legend, not everything. What needs attention opened over the account slides it beside the list at the same zoom, and closing the list brings the view back. Find of something in another environment switches to that environment and frames what it found. In a narrow window the panel is a sheet over the bottom half, and the diagram frames what is open above it. On a phone the top bar is two rows (Attention and the environment; Find and the way to map your own account) and Export steps aside; the rail scrolls sideways and fades at its edge.
  - **Back to where it came from.** A flow or Probably not needed opened from What needs attention goes back to the list on Escape, as its "← What needs attention" link does. A line's label opens the line, like the line itself. An open line is in the URL, so Back closes it alone, as Escape and "← component" do.
  - **Numbers and labels read with their own line.** A step's number sits on its line just after the component it leaves, and a label by the arrow it names, each where it covers no component, no other mark and no other line lit with it at the zoom shown; when a line is too short for that, where it covers least, a line counting less than a name. Numbers and labels are drawn above every line. Framing a flow takes in its lines as drawn and keeps clear of the legend.
  - **Back to a list is back to its view.** A flow opened from What needs attention keeps the view the list was left with; Escape or "← What needs attention" brings it back instead of framing again. A line opened slides into view beside its panel. Work handed on (a queue, a notification) is laid out top to bottom, so when a loop forces a line to climb, it is the one reading data back.
  - **Opening a component never zooms out.** From far out it comes to 0.8–0.85 with its neighbours, or alone when they don't fit, zooming about where it is on screen and sliding only as much as keeps it beside the panel; already close enough, the diagram only slides. No place is framed closer than 0.85, so a small environment doesn't jump in. Pointing at an item of a list lights what it is about and never moves the diagram. A wide flow is fitted by its width (down to 0.45) instead of losing both ends; a tall one starts from its entry at 0.4. An app reached from the internet is framed with it.
  - **Names read wherever the diagram is framed.** Far out, a tile's name grows with the same readable scale as its chips, as far as two lines fit; a flow or an app is never framed further out than 0.4 (far enough for checkout's whole flow, its third parties included), and what doesn't fit starts from its entry. Opening Probably not needed doesn't move the diagram, and What needs attention only slides it.
  - **What the caller sees, and what fails in the background, are two things.** Where errors start is found among the components that answer a flow's caller (lit with the load balancer or API their errors come out of) and, apart, among those working in the background; what callers see is said first. A flow's panel gives the two numbers apart.
  - **A flow's errors are its own.** A component several flows go through has one count of errors: each flow is charged the share its runs make up (InvoiceProcessor's 26 a day go to checkout's 43k runs, not to MonthlyClose's one). When a flow's runs aren't known, nothing is split. On the caller's path one failure shows at each component it crosses (checkout-api's errors are checkout-alb's 5xx), so the path counts once, the most any of its components saw; each component still says its own count, and what the caller sees is that most. A flow with less than one error a day has no mark, and a schedule's first steps read "When it runs", not "Answers the caller".
  - **What isn't drawn moves nothing.** A component with no tile here (opened from Probably not needed, Find or a link) leaves the diagram as it is, undimmed and unmoved, and its panel says it isn't on the diagram shown.
  - **Find** finds everything that has a panel, drawn or not (a security group, an Elastic IP), lists the environment shown first and says each result's environment, and "not on the diagram" of what isn't drawn. Choosing one another environment draws switches to that environment and says so, with the way back; closing it brings the environment back. One no environment draws (a role, a security group) or with no environment opens where you are, and its panel says it isn't on the diagram; "Show every environment" is offered only when another environment draws it. An app or a flow another environment lacks closes with a word saying so. While a service is drawn, the rail keeps only the account and the design.
  - "Show what breaks if this fails" names what stops working, frames it, and each name opens it. Probably not needed dims the diagram only for what of it is drawn.
  - **An environment draws its own side.** In prod or dev the diagram draws that environment's components and what they talk to; the internet and third parties only when that side uses them, so another environment never comes in through them. What needs attention says nothing about what it doesn't draw.
  - A component picked outside what a flow, an app or Probably not needed lights is lit itself, so it never opens dimmed; closing it relights the place. Pointing at an item of a list lights what it is about over anything, a flow included. "← What needs attention" returns to the list as it was, however many panels were opened and closed since. Probably not needed says which of its resources aren't on the diagram (an Elastic IP, a security group, a role). Probably not needed opens from it, with its resources lit.
  - **A line says what its step says.** A line's panel is titled with its one connection as the diagram and a flow's steps word it ("reports-jobs delivers to reports-worker"), then how sprawlr knows it. A line only IAM allows "may never happen", unless a flow goes along it: then sprawlr can't see what the component does, and its flows follow what its policy lets it do. What isn't drawn (a key, a secret, a role, a security group) lights only what it stands for, all of it, even opened over an app that lights part of it, so the diagram never contradicts its panel.
  - **Find keeps the place.** What Find opens where the diagram is opens in the place on screen (an app, a flow), so Escape goes back there; another environment's resource opens the whole account of that environment, with the way back.
  - **A zero is a count.** Where a flow's work runs with no error metric or logs, its errors read "Not measured" and its panel names where they aren't counted. What belongs to no environment and talks to nothing that does is drawn in each environment.
  - **Rows leave room for a number.** Rows are 48 apart inside every box, as outside (ELK reads the spacing per box), so a step's number fits between two stacked components at the zoom a flow opens at. A line a loop makes climb back up goes straight up out of the top of its component into the bottom of the other, with at most one jog, passing no component or box name and running along no other line; with no clean way it keeps its route, drawn as a detour. A place in a small environment is framed with the boxes it sits in whole when that takes it at most 15% further out, and what Find opens in another environment is centred. The whole account opens at 0.6 or closer, from the internet down (names about 13 px); an account wider than the window at 0.6 is fitted by its width instead, down to 0.45. Closing What needs attention opened from a link frames it that way, unless the diagram was moved by hand meanwhile. Every piece of a route is horizontal or vertical. A tile's zone and change chips hang off its edges, on a corner no line reaches, so an arrowhead or a step number never sits on one; with a line at every corner, a chip slides along an edge to the nearest clear place, over the tile if it can, out past its side if not (held by its inner side), keeping off the other components and the boxes' names. A component's panel keeps its own alarms when an insight about another component only names it. A flow that hands no work on shows no background errors count; a line's panel lists only the other flows it is part of; the legend explains only the kinds of line drawn; a role, key or secret nothing drawn uses says so. A component's panel uses the verbs its lines use ("Routes to", "Invokes", "Calls" for an API outside the account), says what is wrong with it in full only on the component it is about (on another it names, one line that opens it), heads what is only good to know "Good to know", and says a CDN runs at AWS edge locations, not in a region. A wheel or two fingers move the diagram, as a document scrolls; a pinch, Ctrl or ⌘ with the wheel, and the buttons zoom, and the legend lets clicks through to what is under it. What needs attention comes back where it was left, with the item opened focused. A component's connections are listed "Into it" and "From it" as their lines say them, in the direction drawn, and its sentence turns them round the same way ("Gets messages from", "Invoked by"); what only IAM allows and the diagram leaves out is apart, not counted. "Show what breaks" rings just what it lists, and a flow's entry says the flow starts there. A connection's count says what is listed ("1 + 1 allowed by IAM"), and a component of another environment says which ("report-generator (dev)"); access from another environment is in What needs attention where it reaches too. A flow's errors read one fact a line; what saturates first across the account says "Across the account" over it. A panel opened from another place has one way back, named, and no ×. Find says when a key or a role is not on the diagram, and lists what the diagram draws before a security group or a role. Switching environment opens the same component of the other one, says what the other lacks, and coming back returns to where it was left. Opening a panel moves the focus to its title; closing it gives the focus back. The account, with nothing open, says what to act on now in one line over the diagram: the first two items about different things, each opening what it is about, and how many more, which opens the list. The URL names the environment shown (`?env=dev`, `?env=all`), so a reload, a shared link, Back and Forward keep it; switching environment replaces the step instead of adding one.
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
  - the account menu (scan, refresh health, open a snapshot, back to the demo), Back and Forward, Find (`/`), the environment switch (only when an app runs in more than one environment; it opens on prod or the first one, and every environment at once is shown only when Find or a link needs it), What needs attention with its count, and Export (Documentation; Code for the whole account or an app);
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
- **Layout (`features/canvas/layout.ts`):** ELK layered top to bottom, with containers as compound nodes and orthogonal routes; a line that climbs back up is routed again by `climbStraight` (`route.ts`). It is deterministic for the same model.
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
  - us-east-1 with prod-vpc, holding Public subnets (checkout-alb) and Private subnets (checkout-api, reports-worker, checkout-orders-db), and search-products in "Subnet not known";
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
- [x] Given the demo account in a 1440×900 window, when the whole account is framed, then the zoom is at least 0.6, from the internet down, with the rest a scroll away.

## Open questions

- Six as the threshold for collapsing a kind is a guess. Check it against a real account with more than 100 resources.
- OpenSearch domains aren't read by the scan beyond their inventory, so they land in "Subnet not known". Reading `VPCOptions.SubnetIds` would place them in their tier.
- Changes since the last scan could also show what was removed, as ghosts on the diagram.
