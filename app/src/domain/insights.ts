// Flows and capacity, read from the snapshot's insights.
import { fmtCount, fmtX, sentence } from "./format";
import type { Capacity, Flow, Insights, Priority, Snapshot } from "./types";

export const EMPTY_INSIGHTS: Insights = { flows: [], capacity: [], insights: [], lifecycle: [] };

/** How often a flow runs, as read: a rate for what callers or events start, the last 24 hours for what starts itself (a schedule may run once a month). */
export function runsSaid(f: Pick<Flow, "trigger" | "runs_24h">): string | null {
  if (f.runs_24h === null) return null;
  return f.trigger === "self_started" ? `${fmtCount(f.runs_24h)} in 24 h` : `${fmtCount(f.runs_24h)}/day`;
}

export const insightsOf = (snap: Snapshot): Insights => ({ ...EMPTY_INSIGHTS, ...(snap.insights ?? {}) });

export function capacityIndex(ins: Insights): Map<string, Capacity> {
  return new Map(ins.capacity.map((c) => [c.node, c]));
}

/** Capacity with a limit it can reach (headroom is null when measured idle). */
export type Bounded = Capacity & { headroom: number };
const bounded = (c: Capacity): c is Bounded => c.headroom !== null;

/** A limit closer than this many times today's traffic is to act on now; further, to plan for (as the Rust domain says). */
export const ACT_NOW_HEADROOM = 1.2;

/** A limit this many times today's traffic away, or more, isn't worth a figure (as the Rust domain says). */
export const FAR_HEADROOM = 10;
/** How urgent What needs attention says a component's limit is; null when it says nothing of it. */
export const limitUrgency = (ins: Insights, node: string): Priority | null => ins.insights.find((x) => x.kind === "bottleneck" && x.nodes[0] === node)?.priority ?? null;

/** A component's load in its busiest hour, and how far its limit is. */
export function loadSaid(c: Capacity): string {
  const load = sentence(c.basis);
  if (c.headroom === null) return `${load}, with no limit in sight.`;
  return c.headroom < FAR_HEADROOM ? `${load}. Reaches its limit at ${fmtX(c.headroom)} today's traffic.` : `${load}, far from its limit.`;
}

/**
 * Load of the resources in `scope`: how many have load figures at all, and those that can reach
 * a limit, in the order they break. The headroom itself is computed in Rust.
 */
export function limitsIn(capacity: Iterable<Capacity>, scope: ReadonlySet<string>): { measured: number; order: Bounded[] } {
  const here = [...capacity].filter((c) => scope.has(c.node));
  return { measured: here.length, order: here.filter(bounded).sort((a, b) => a.headroom - b.headroom) };
}

export function flowsThrough(ins: Insights, id: string): Flow[] {
  return ins.flows.filter((f) => f.nodes.includes(id));
}
