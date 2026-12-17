// What needs attention: insights and findings in one list, most urgent first, kept to the
// environment and app on screen, without saying the same thing twice.
import { inEnvOf, otherEnv, permissionOnly, type Index } from "./graph";
import { unusedIn } from "./canvas";
import { withEnv } from "./format";
import { displayName, envName, layerOf } from "./vocabulary";
import type { ArchEdge, Finding, Flow, Insights, Priority } from "./types";


/** Insights about a flow whose evidence (logs, latency) is on one component: they open the flow with it selected. */
const LANDS_ON_NODE = new Set(["error_origin", "slow_hop"]);
export interface AttentionItem {
  key: string;
  priority: Priority;
  title: string;
  detail: string;
  action: string | null;
  /** What it is about, by name. */
  about: string;
  /** The components it is about, to light on the diagram. */
  nodes: string[];
  /** A flow, with the component its evidence is in when one is (where errors start, the slow hop); or a component. */
  open: { flow: string; node?: string } | { node: string };
}

/** What goes over an item's title: what it is about, unless the title already names it. */
export const overTitle = (x: AttentionItem): string | null => (x.title.includes(x.about) ? null : x.about);

export interface Attention {
  items: AttentionItem[];
  /** Resources that look unused in this scope, and what they cost a month. */
  cleanup: { count: number; monthly: number };
}

const ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
/** Findings that only repeat what an insight about the same component already explains. */
const SIGNALS = new Set(["alarm", "metric_alert"]);

export function attentionOf(ix: Index, ins: Insights, findings: Finding[], { env, app }: { env: string | null; app: string | null }): Attention {
  const inScope = (id: string) => {
    const n = ix.byId.get(id);
    // A role, a key or a secret with no environment is the account's: said in every environment.
    const accountWide = !!n && !n.env && layerOf(n) === "identity";
    return !!n && (inEnvOf(ix, n, env) || accountWide) && (app === null || n.app?.value === app);
  };
  const name = (id: string) => (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : id);
  const flowOf = (id: string | null) => (id ? ins.flows.find((f) => f.id === id) : undefined);

  const insights = ins.insights.filter((x) => {
    const f = flowOf(x.flow);
    if (f && env !== null && f.env !== null && f.env !== env) return false;
    return x.nodes.some(inScope) || (!!f && x.nodes.length === 0 && (app === null || f.app === app));
  });
  const explained = new Set(insights.flatMap((x) => x.nodes));

  // Access from another environment is said where it reaches too, naming where it comes from:
  // only what IAM alone allows, as the rule counts it, not what its configuration calls.
  const crossAccess = (e: ArchEdge) => permissionOnly(e) && e.kind !== "network_reachable" && e.kind !== "assumes_role";
  const reached = (f: Finding) =>
    f.rule === "cross_env_access"
      ? [...new Set((ix.out.get(f.node) ?? []).filter(crossAccess).map((e) => e.to))].filter((to) => to !== f.node && otherEnv(ix, f.node, to) && inScope(to))
      : [];
  const about = (id: string) => {
    const n = ix.byId.get(id);
    const own = n?.env ? envName(n.env.value) : null;
    return withEnv(name(id), env !== null && own !== null && own !== env ? own : undefined);
  };

  const items: AttentionItem[] = [
    ...insights.map(
      (x, i): AttentionItem => ({
        key: `insight:${i}:${x.kind}`,
        priority: x.priority,
        title: x.title,
        detail: x.detail,
        action: x.action,
        // What saturates first across the account says so, in the account's list and an app's, as one in a flow names the flow.
        about: x.flow ? (flowOf(x.flow)?.name ?? name(x.nodes[0])) : x.kind === "bottleneck" ? "Across the account" : name(x.nodes[0]),
        nodes: x.nodes.filter(inScope),
        open: x.flow ? { flow: x.flow, ...(LANDS_ON_NODE.has(x.kind) && x.nodes[0] ? { node: x.nodes[0] } : {}) } : { node: x.nodes[0] },
      }),
    ),
    ...findings
      .map((f) => ({ f, reaches: inScope(f.node) ? [f.node] : reached(f) }))
      .filter(({ f, reaches }) => reaches.length > 0 && !(SIGNALS.has(f.rule) && explained.has(f.node)))
      .map(
        ({ f, reaches }): AttentionItem => ({
          key: `finding:${f.node}:${f.rule}`,
          priority: f.severity,
          title: f.title,
          detail: f.detail,
          action: null,
          about: about(f.node),
          nodes: reaches,
          open: { node: f.node },
        }),
      ),
  ];
  // Stable: insights stay ahead of findings of the same priority.
  items.sort((a, b) => ORDER[a.priority] - ORDER[b.priority]);

  // What is unused belongs to no app: it is counted for the environment shown.
  const unused = unusedIn(ix, ins, env);
  return { items, cleanup: { count: unused.length, monthly: unused.reduce((s, l) => s + (l.monthly_cost ?? 0), 0) } };
}

/** How an app is marked, the same way as its components: red when something is to act on now, amber when only to plan for. */
export function attentionTone(a: Attention): "alarm" | "warning" | null {
  if (a.items.some((x) => x.priority === "high")) return "alarm";
  if (a.items.some((x) => x.priority === "medium")) return "warning";
  return null;
}

/**
 * How each flow is marked in the list of flows: as the most urgent item about how it runs, said by
 * those items' titles. An item about one flow marks only that flow; one about components, every
 * flow the first of them is on. How a component is set up (a finding) is marked on the component, not its flows.
 */
export function flowMarks(flows: Flow[], a: Attention): Map<string, { tone: "alarm" | "warning"; said: string }> {
  const out = new Map<string, { tone: "alarm" | "warning"; said: string }>();
  for (const f of flows) {
    const about = flowItems(f, a);
    const tone = attentionTone({ ...a, items: about });
    if (!tone) continue;
    const most = tone === "alarm" ? "high" : "medium";
    out.set(f.id, { tone, said: about.filter((x) => x.priority === most).map((x) => x.title).join("; ") });
  }
  return out;
}

/**
 * The items about how `f` runs: one about the flow itself, or about components the first of which
 * it goes through (a queue, not the function that reads it).
 */
export function flowItems(f: Flow, a: Attention): AttentionItem[] {
  const on = new Set(f.nodes);
  return a.items.filter((x) => x.key.startsWith("insight:") && ("flow" in x.open ? x.open.flow === f.id : on.has(x.nodes[0])));
}

/**
 * What a flow's own panel adds of the list: what to act on or plan for that its steps don't already
 * say in their own words (where errors start and what reaches its limit first, they do). What is only
 * good to know stays in the list.
 */
export const notToldByFlow = (x: AttentionItem) => x.priority !== "low" && !/:(error_origin|bottleneck)$/.test(x.key);

/** The heading over what a component's panel says of it: "Good to know" when none of it is to act on or plan for. */
export const attentionHeading = (priorities: Priority[]) => (priorities.some((p) => p !== "low") ? "Needs attention" : "Good to know");

/**
 * What the list says of a component, for its panel: its insights (it comes first in them) are said
 * in full there; what only lights it (another's insight, access from another environment), as one
 * line pointing at the one it is about. Its own findings come to the panel apart.
 */
export function insightsOn(items: AttentionItem[], id: string): { own: AttentionItem[]; named: AttentionItem[] } {
  const lit = items.filter((x) => x.nodes.includes(id));
  return {
    own: lit.filter((x) => x.key.startsWith("insight:") && subjectOf(x) === id),
    // A finding about the component itself is its panel's own, said in full there.
    named: lit.filter((x) => subjectOf(x) !== id),
  };
}

/** The component an item is said in full on: the one a finding opens, or the first an insight lights. */
export const subjectOf = (x: AttentionItem): string => (!("flow" in x.open) && x.key.startsWith("finding:") ? x.open.node : x.nodes[0]);

/** An item said as one line on another component it lights: a finding names whose it is, an insight's title does. */
export const namedLine = (x: AttentionItem): string => (x.key.startsWith("finding:") ? `${x.about}: ${x.title}` : x.title);

/** What to act on now, said in a line over the diagram: the first items about different things, and how many more. */
export function actNow(a: Attention, max = 2): { first: AttentionItem[]; more: number } {
  const high = a.items.filter((x) => x.priority === "high");
  const first: AttentionItem[] = [];
  for (const x of high) if (first.length < max && !first.some((f) => f.about === x.about)) first.push(x);
  return { first, more: high.length - first.length };
}

/** An item as the line over the diagram says it: what it is about first, unless its title names it. */
export const actNowText = (x: AttentionItem): string => (overTitle(x) ? `${x.about}: ${x.title}` : x.title);
