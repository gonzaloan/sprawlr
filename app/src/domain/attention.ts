// What needs attention: insights and findings in one list, most urgent first, kept to the
// environment and app on screen, without saying the same thing twice.
import { inEnvOf, otherEnv, permissionOnly, type Index } from "./graph";
import { withEnv } from "./format";
import { displayName, envName, layerOf } from "./vocabulary";
import type { ArchEdge, ChangeRow, Finding, Flow, Insights, Priority } from "./types";


/** Insights about a flow whose evidence (logs, latency) is on one component: they open the flow with it selected. */
const LANDS_ON_NODE = new Set(["error_origin", "slow_hop"]);

export interface AttentionItem {
  key: string;
  /** What the changes since the last scan call it, the same in every read. */
  changeKey: string;
  priority: Priority;
  title: string;
  detail: string;
  action: string | null;
  /** What it is about, by name. */
  about: string;
  /** The scan before didn't have it. */
  fresh: boolean;
  /** The components it is about, to light on the diagram. */
  nodes: string[];
  /** The settings that changed on them since the scan before, where that may be why: a finding says its own reason. */
  changed: ChangeRow[];
  /** A flow, with the component its evidence is in when one is (where errors start, the slow hop); or a component. */
  open: { flow: string; node?: string } | { node: string };
}

/** What goes over an item's title: what it is about, unless the title already names it. */
export const overTitle = (x: AttentionItem): string | null => (x.title.includes(x.about) ? null : x.about);

/**
 * What goes under an item's title in the list. To act on now: what to do, or why when nothing says
 * what to do (a finding's reason says both); its panel says the rest. What can wait is a title to pick from.
 */
export const listSays = (x: AttentionItem): string | null => (x.priority === "high" ? x.action || x.detail || null : null);

export interface Attention {
  items: AttentionItem[];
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

  // Told apart as the scans' comparison does (`Finding::key`, `status::key`): by its rule and its component, never by its words.
  const newKeys = new Set(ix.snap.changes?.new_keys);
  const told = (changeKey: string) => ({ changeKey, fresh: newKeys.has(changeKey) });
  const settingsChanged = (ix.snap.changes?.rows ?? []).filter((r) => r.tag === "changed");
  const changedOn = (nodes: string[]) => settingsChanged.filter((r) => r.id !== null && nodes.includes(r.id));
  const items: AttentionItem[] = [
    ...insights.map(
      (x, i): AttentionItem => ({
        key: `insight:${i}:${x.kind}`,
        priority: x.priority,
        title: x.title,
        detail: x.detail,
        action: x.action,
        ...told(`${x.kind}:${x.nodes[0] ?? ""}`),
        // What reaches its limit first across the account says so, in the account's list and an app's, as one in a flow names the flow.
        about: x.flow ? (flowOf(x.flow)?.name ?? name(x.nodes[0])) : x.kind === "bottleneck" ? "Across the account" : name(x.nodes[0]),
        nodes: x.nodes.filter(inScope),
        changed: changedOn(x.nodes),
        // What limits a component is said, with what to do, in its own panel.
        open: x.flow && x.kind !== "bottleneck" ? { flow: x.flow, ...(LANDS_ON_NODE.has(x.kind) && x.nodes[0] ? { node: x.nodes[0] } : {}) } : { node: x.nodes[0] },
      }),
    ),
    ...findings
      .map((f) => ({ f, reaches: [...(inScope(f.node) ? [f.node] : []), ...reached(f)] }))
      .filter(({ f, reaches }) => reaches.length > 0 && !explainedBy(f, insights))
      .map(
        ({ f, reaches }): AttentionItem => ({
          key: `finding:${f.node}:${f.rule}${f.rule === "metric_alert" ? `:${f.title}` : ""}`,
          priority: f.severity,
          ...findingSaid(f),
          action: null,
          about: about(f.node),
          ...told(`${f.rule}:${f.node}${f.rule === "metric_alert" ? `:${f.title}` : ""}`),
          nodes: reaches,
          changed: [],
          open: { node: f.node },
        }),
      ),
  ];
  // Stable: insights stay ahead of findings of the same priority.
  items.sort((a, b) => ORDER[a.priority] - ORDER[b.priority]);
  return { items };
}

/** As the tray's status counts them (`status::of`): whether an insight about the same component, at least as urgent, already says what an alarm or a metric only signals. */
export const explainedBy = (f: Finding, insights: { priority: Priority; nodes: string[] }[]): boolean =>
  SIGNALS.has(f.rule) && insights.some((x) => ORDER[x.priority] <= ORDER[f.severity] && x.nodes.includes(f.node));

/** `explainedBy` for a component's panel, from the items it shows: errors that start elsewhere and show here say what its metric counts. */
export const alreadyTold = (f: Finding, shown: AttentionItem[]): boolean =>
  explainedBy(f, shown.filter((x) => x.key.startsWith("insight:")));

/** A finding's title and detail. A metric's detail is its title with the number: the number is the title, once. */
export const findingSaid = (f: Finding): { title: string; detail: string } =>
  f.rule === "metric_alert" ? { title: f.detail.replace(/\.$/, ""), detail: "" } : { title: f.title, detail: f.detail };

/** Whether a finding already says why its component looks unused, so nothing else needs to. */
export const saysUnused = (f: Finding): boolean => f.detail.includes("nothing has used it");

/** Most urgent first; what is as urgent keeps its order. */
export const byUrgency = <T>(xs: T[], priority: (x: T) => Priority): T[] => [...xs].sort((a, b) => ORDER[priority(a)] - ORDER[priority(b)]);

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
    const tone = attentionTone({ items: about });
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

/** How urgent something is, in words: the list, an app's panel and a component's say it the same way. */
export const URGENCY: { priority: Priority; said: string }[] = [
  { priority: "high", said: "Act now" },
  { priority: "medium", said: "Plan for it" },
  { priority: "low", said: "Good to know" },
];

/** Good to know stays folded under what is more urgent; alone, it is what the list has to say. */
export const foldsGoodToKnow = (items: AttentionItem[]): boolean => items.some((x) => x.priority !== "low");

/** What a key says, whichever component it is of: its rule and, of a metric, which one (throttles aren't CPU). */
function whatOf(changeKey: string): string {
  const [rule, ...rest] = changeKey.split(":");
  return rule === "metric_alert" ? `${rule}:${rest.at(-1)}` : rule;
}

/** More of one kind than this read as one, the rest folded under the first. */
const REPEATS_ABOVE = 3;

/**
 * The list with what is said of many components ("has no dead-letter queue", of twelve queues) said
 * once, where the first was. What to act on now, or is new since the last scan, is never folded.
 */
export function foldRepeats(items: AttentionItem[]): { item: AttentionItem; more: AttentionItem[] }[] {
  const ruleOf = (x: AttentionItem) => (x.priority === "high" || x.fresh ? null : `${x.priority}:${whatOf(x.changeKey)}`);
  const alike = new Map<string | null, AttentionItem[]>();
  for (const x of items) alike.set(ruleOf(x), [...(alike.get(ruleOf(x)) ?? []), x]);
  return items.flatMap((item) => {
    const same = ruleOf(item) === null ? [] : alike.get(ruleOf(item))!;
    if (same.length <= REPEATS_ABOVE) return [{ item, more: [] }];
    return same[0] === item ? [{ item, more: same.slice(1) }] : [];
  });
}

export const urgencySaid = (p: Priority): string => URGENCY.find((u) => u.priority === p)!.said;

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

/** What to act on now, said in a line over the diagram: the first item. The list has the rest. */
export const actNow = (a: Attention): AttentionItem | undefined => a.items.find((x) => x.priority === "high");

/** An item as the line over the diagram says it: what it is about first, unless its title names it. */
export const actNowText = (x: AttentionItem): string => (overTitle(x) ? `${x.about}: ${x.title}` : x.title);
