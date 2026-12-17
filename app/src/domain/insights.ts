// Flows and capacity, read from the snapshot's insights.
import { fmtCount } from "./format";
import type { Capacity, Flow, Insights, Snapshot } from "./types";

export const EMPTY_INSIGHTS: Insights = { flows: [], capacity: [], insights: [], lifecycle: [] };

/** How often a flow runs, as read: a rate for what callers or events start, the last 24 hours for what starts itself (a schedule may run once a month). */
export function runsSaid(f: Pick<Flow, "trigger" | "runs_24h">): string | null {
  if (f.runs_24h === null) return null;
  return f.trigger === "self_started" ? `${fmtCount(f.runs_24h)} in the last 24 h` : `${fmtCount(f.runs_24h)}/day`;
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
