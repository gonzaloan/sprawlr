// Where a person is on the diagram, how that reads as a URL (so Back, Forward and links work),
// and the steps of history behind it.
import type { Flow } from "./types";
import { inEnv, type Index } from "./graph";
import { displayName } from "./vocabulary";
import { flowsIn } from "./canvas";

/** What the diagram shows: the account (all of it, an app, a flow, what is probably not needed), or a design being drawn. */
export type Place = { kind: "overview" } | { kind: "app"; name: string } | { kind: "flow"; id: string } | { kind: "cleanup" } | { kind: "design" };

export interface Whereabouts {
  place: Place;
  /** The component whose panel is open. */
  selected: string | null;
  /** What needs attention is open in the panel. */
  attention: boolean;
  /** The line whose panel is open, over the component or the place. */
  line?: string;
  /** The environment shown: `null` is every environment; left out, the one already on screen. */
  env?: string | null;
}

/** The same whereabouts with no line open. */
export const withoutLine = (w: Whereabouts): Whereabouts => ({ place: w.place, selected: w.selected, attention: w.attention, ...envOf(w) });

export const HOME: Readonly<Whereabouts> = Object.freeze({ place: { kind: "overview" }, selected: null, attention: false } as const);

const enc = encodeURIComponent;
const ALL_ENVS = "all";
const envOf = (w: Whereabouts) => (w.env === undefined ? {} : { env: w.env });

/** `#/`, `#/app/checkout?selected=<id>`, `#/flow/<id>`, `#/?show=attention`… */
export function toHash(w: Whereabouts): string {
  const p = w.place;
  const path = p.kind === "overview" ? "" : p.kind === "cleanup" || p.kind === "design" ? p.kind : `${p.kind}/${enc(p.kind === "app" ? p.name : p.id)}`;
  const query = new URLSearchParams();
  if (w.selected) query.set("selected", w.selected);
  if (w.attention) query.set("show", "attention");
  if (w.line) query.set("line", w.line);
  if (w.env !== undefined) query.set("env", w.env ?? ALL_ENVS);
  const q = query.toString();
  return `#/${path}${q ? `?${q}` : ""}`;
}

/**
 * The whereabouts a hash names; the whole account for anything else, a mangled link included.
 * Links from before the single diagram still open: `?tab=` is ignored, `#/resource/<id>` selects it.
 */
export function fromHash(hash: string): Whereabouts {
  try {
    const [path, q = ""] = hash.replace(/^#\/?/, "").split("?");
    const query = new URLSearchParams(q);
    const [kind, raw] = path.split("/");
    const value = raw === undefined ? "" : decodeURIComponent(raw);
    const attention = query.get("show") === "attention";
    const envParam = query.get("env");
    const env = envParam === null ? {} : { env: envParam === ALL_ENVS ? null : envParam };
    if (kind === "resource" && value) return { place: { kind: "overview" }, selected: value, attention, ...env };
    const place: Place | null =
      kind === "" ? { kind: "overview" }
      : kind === "cleanup" ? { kind: "cleanup" }
      : kind === "design" ? { kind: "design" }
      : kind === "app" && value ? { kind: "app", name: value }
      : kind === "flow" && value ? { kind: "flow", id: value }
      : null;
    if (!place) return { ...HOME, ...env };
    const line = query.get("line");
    return { place, selected: query.get("selected"), attention, ...(line ? { line } : {}), ...env };
  } catch {
    return HOME;
  }
}

/**
 * The same whereabouts, kept to what the snapshot on screen has: a place it lacks becomes the
 * whole account, a selection it lacks is dropped. Links and Back can name another snapshot's.
 */
export function resolve(ix: Index, flows: Flow[], w: Whereabouts): Whereabouts {
  const p = w.place;
  const known = p.kind === "app" ? ix.snap.nodes.some((n) => n.app?.value === p.name) : p.kind === "flow" ? flows.some((f) => f.id === p.id) : true;
  if (!known) return { ...HOME, ...envOf(w) };
  const kept = w.selected && (p.kind === "design" || ix.byId.has(w.selected)) ? w.selected : null;
  return { place: p, selected: kept, attention: w.attention, ...(w.line ? { line: w.line } : {}), ...envOf(w) };
}

/**
 * What Escape closes: a line's panel, the component's, then what needs attention, then the flow or app. A place
 * opened from a list goes back to that list (`from`), as its back link does.
 */
export function stepBack(w: Whereabouts, from: Whereabouts | null = null): Whereabouts | null {
  if (w.line) return withoutLine(w);
  if (w.selected) return { ...w, selected: null };
  if (from) return from;
  if (w.attention) return { ...w, attention: false };
  // A drawing is left from its panel's ×, never by a stray Escape.
  if (w.place.kind === "design") return null;
  if (w.place.kind !== "overview") return HOME;
  return null;
}

/** Steps of history: the one on screen and the furthest one Forward can reach. */
export interface Steps {
  at: number;
  last: number;
}

/** A new place: one step on, and nothing ahead any more. */
export const pushed = (s: Steps): Steps => ({ at: s.at + 1, last: s.at + 1 });

/** Back or Forward to a history entry; one without a step (a hash typed in the address bar) is a new step. */
export function popped(s: Steps, state: unknown): Steps {
  const at = stepOf(state);
  return at === null ? pushed(s) : { at, last: Math.max(s.last, at) };
}

/** The steps a page opens on, from its history entry (a reload keeps it). */
export function startAt(state: unknown): Steps {
  const at = stepOf(state) ?? 0;
  return { at, last: at };
}

const stepOf = (state: unknown): number | null => {
  const at = (state as { at?: unknown } | null)?.at;
  return typeof at === "number" ? at : null;
};

/** What is open around the diagram, for the panel to show. */
export interface Opened {
  /** A design is on screen: it has its own panel. */
  designing: boolean;
  /** A line's panel. */
  line: boolean;
  /** A component's panel. */
  selected: boolean;
  /** What needs attention. */
  attention: boolean;
  /** The flow shown, by name. */
  flow: string | null;
  cleanup: boolean;
  /** The app shown, by name. */
  app: string | null;
}

export type Panel = "connection" | "details" | "attention" | "steps" | "cleanup" | "app" | null;

/** The panel shown: the most specific thing open, a line, then a component, the list, then the place. */
export function panelFor(o: Opened): Panel {
  if (o.designing) return null;
  if (o.line) return "connection";
  if (o.selected) return "details";
  if (o.attention) return "attention";
  if (o.flow) return "steps";
  if (o.cleanup) return "cleanup";
  return o.app ? "app" : null;
}

/** Where closing a component's or a line's panel goes back to, said on the way back. */
export function backTo(o: Opened): string | null {
  if (o.attention) return "What needs attention";
  if (o.flow) return `Steps of ${o.flow}`;
  if (o.cleanup) return "Probably not needed";
  return o.app;
}

/** Whether the place has something in this environment: switching to one without it closes it. */
export function placeIn(ix: Index, flows: Flow[], p: Place, env: string | null): boolean {
  if (p.kind === "flow") return flowsIn(flows, env).some((f) => f.id === p.id);
  if (p.kind === "app") return ix.snap.nodes.some((n) => n.app?.value === p.name && inEnv(n, env));
  return true;
}

/**
 * Where switching to `env` lands: where it was left, if it still has that; otherwise the place and
 * the component shown, or the same component of that environment, and the name of what closes.
 */
export function switchedTo(ix: Index, flows: Flow[], here: Whereabouts, env: string | null, left?: Whereabouts): { here: Whereabouts; closed: string | null } {
  const has = (id: string | null) => id === null || (!!ix.byId.get(id) && inEnv(ix.byId.get(id)!, env));
  if (left && placeIn(ix, flows, left.place, env) && has(left.selected)) return { here: left, closed: null };
  const placeKept = placeIn(ix, flows, here.place, env);
  const place = placeKept ? here.place : { kind: "overview" as const };
  const shown = here.selected ? ix.byId.get(here.selected) : undefined;
  const twin = shown && !has(shown.id) ? ix.snap.nodes.find((n) => n.id !== shown.id && n.kind.type === shown.kind.type && displayName(n) === displayName(shown) && inEnv(n, env)) : undefined;
  const selected = !shown || has(shown.id) ? here.selected : (twin?.id ?? null);
  const p = here.place;
  const placeName = p.kind === "flow" ? flows.find((f) => f.id === p.id)?.name : p.kind === "app" ? p.name : undefined;
  const closed = !placeKept && placeName ? placeName : shown && !selected ? displayName(shown) : null;
  return { here: { place, selected, attention: here.attention, env }, closed };
}
