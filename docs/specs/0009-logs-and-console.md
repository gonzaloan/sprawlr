# 0009. Get from a component to its logs, and to its page in AWS

Status: Built · Date: 2026-12-23

## Problem

Someone finds the component they were looking for, sees it fail or wants to check it, and has nowhere to go from there. The scan reads no error lines unless they were asked for beforehand, for every component at once, so its panel says nothing about logs. To look, they open the AWS console, pick the region, find the service, and search for a name they just had on screen.

## Outcome

- From a component's panel, its logs of the last 24 hours in CloudWatch are one click away, and so is its own page in the AWS console.
- Its errors can be read inside sprawlr, for that component alone, without scanning again.

## Scope

**In:**
- "Open in AWS" for the kinds with a page of their own.
- A Logs section for every component that writes to a log group sprawlr knows: open it in CloudWatch, or read its errors here.

**Out (and why):**
- Raw log lines in sprawlr: they hold content (ADR 0003). CloudWatch shows them, to whoever may see them.
- Following logs live: it polls, and it bills while nobody looks.
- Links in the browser demo: its account doesn't exist.
- China and GovCloud: their consoles live on other addresses. No link is better than a wrong one.

## Experience

At the top of the panel, under where the component runs, a row of actions:
- **Logs**: its log group in CloudWatch, last 24 hours. It is there when the component has one log group.
- **Open in AWS**: its page in the console.

Both open the person's browser, signed in as they are there.

**Logs**, a section further down, in the panel of a function, a service or anything else with a log group:
- With several groups, one link each, by name.
- **Read its errors**: what it costs is said next to it, before the click, the first time and again. While it reads, the button says so. After, the errors by pattern, most common first, and when they were read.
- Nothing found: "No error lines in the last 24 hours." No log group: "There is no log group /aws/lambda/orders-api in us-east-1."
- A query that fails or takes too long: what CloudWatch answered. What was read before stays, and nothing is said of logs that were not read.
- Not signed in, or no permission: the message AWS gives and what to do, in the same place.

"Refresh health" reads errors again only for the components they were read for, and says so with what it costs.

## Design

- Domain (UI): `console.ts`, pure functions from a node to its page and its log groups' pages. `null` when there is none.
- Port `ErrorLogSource::read_errors` takes the components wanted, or `None` for all of them.
- Use case `read_component_errors`: the stored scan, one component, saved back. The scan keeps its date and its health: only the logs are new.
- Desktop: `read_component_errors(component)` works on the stored scan with the last profile that worked. `open_in_aws(url)` opens `https://console.aws.amazon.com` and `https://<region>.console.aws.amazon.com`, and nothing else.
- Snapshot contract: unchanged (`attrs.log_errors`).
- Costs: Logs Insights bills per GB scanned in that log group. Only ever on a click (ADR 0005). Opening the console costs nothing.
- Permissions: the ones error logs already need (`logs:StartQuery`, `logs:GetQueryResults`, `logs:DescribeLogGroups`), optional.
- Privacy: patterns are masked before they are kept (ADR 0003). Links carry the region and the resource's name to AWS, where it already is.

## Acceptance criteria

- [x] Given a function in a scan without error logs, when its panel opens, then it offers its log group in CloudWatch and to read its errors, with what that bills.
- [x] Given its errors were read, when health is refreshed, then only its logs are read again.
- [x] Given its errors were read, then the scan's date doesn't change.
- [x] Given an address that isn't the AWS console, when the desktop app is asked to open it, then it refuses.
- [x] Given a query that fails, then the component keeps the errors it had, and is never said to have none.
- [x] Given the keyboard on "Read its errors", when the reading ends, then the focus is still on that button.
- [x] Given a snapshot whose region isn't one, then nothing links to AWS.
- [x] Given the demo, then nothing links to AWS.

## Open questions

- None.
