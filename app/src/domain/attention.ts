// What needs attention: insights and findings in one list, most urgent first, kept to the
// environment and app on screen, without saying the same thing twice.
import { inEnv, type Index } from "./graph";
import { unusedIn } from "./canvas";
import { displayName } from "./vocabulary";
import type { Finding, Insights, Priority } from "./types";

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
  open: { flow: string } | { node: string };
}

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
    return !!n && inEnv(n, env) && (app === null || n.app?.value === app);
  };
  const name = (id: string) => (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : id);
  const flowOf = (id: string | null) => (id ? ins.flows.find((f) => f.id === id) : undefined);

  const insights = ins.insights.filter((x) => {
    const f = flowOf(x.flow);
    if (f && env !== null && f.env !== null && f.env !== env) return false;
    return x.nodes.some(inScope) || (!!f && x.nodes.length === 0 && (app === null || f.app === app));
  });
  const explained = new Set(insights.flatMap((x) => x.nodes));

  const items: AttentionItem[] = [
    ...insights.map(
      (x, i): AttentionItem => ({
        key: `insight:${i}:${x.kind}`,
        priority: x.priority,
        title: x.title,
        detail: x.detail,
        action: x.action,
        about: x.flow ? (flowOf(x.flow)?.name ?? name(x.nodes[0])) : name(x.nodes[0]),
        nodes: x.nodes.filter(inScope),
        open: x.flow ? { flow: x.flow } : { node: x.nodes[0] },
      }),
    ),
    ...findings
      .filter((f) => inScope(f.node) && !(SIGNALS.has(f.rule) && explained.has(f.node)))
      .map(
        (f): AttentionItem => ({
          key: `finding:${f.node}:${f.rule}`,
          priority: f.severity,
          title: f.title,
          detail: f.detail,
          action: null,
          about: name(f.node),
          nodes: [f.node],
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
