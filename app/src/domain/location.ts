// Where a person is on the diagram, how that reads as a URL (so Back, Forward and links work),
// and the steps of history behind it.
import { twinsOf } from "./resource";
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
  /** The group of components whose list is open, or was when one of them was opened from it. */
  group?: string;
  /** The line whose panel is open, over the component or the place. */
  line?: string;
  /** The environment shown: `null` is every environment; left out, the one already on screen. */
  env?: string | null;
}

/** The same whereabouts with no line open. */
export const withoutLine = (w: Whereabouts): Whereabouts => ({ place: w.place, selected: w.selected, attention: w.attention, ...groupIn(w), ...envOf(w) });

export const HOME: Readonly<Whereabouts> = Object.freeze({ place: { kind: "overview" }, selected: null, attention: false } as const);

const enc = encodeURIComponent;
const ALL_ENVS = "all";
const envOf = (w: Whereabouts) => (w.env === undefined ? {} : { env: w.env });
const groupIn = (w: Whereabouts) => (w.group ? { group: w.group } : {});

/**
 * Opening a component, or closing the one open (`null`). One picked from its group's list keeps the way
 * back to it; picked anywhere else, the list closes.
 */
export function picking(w: Whereabouts, id: string | null, fromGroup = false): Whereabouts {
  const { group, ...rest } = withoutLine(w);
  const kept = group && (fromGroup || (id === null && w.selected)) ? { group } : {};
  return { ...rest, selected: id, ...kept };
}

/** Opening a group's list, over whatever component was open. */
export const openingGroup = (w: Whereabouts, group: string): Whereabouts => ({ ...withoutLine(w), selected: null, group });

/** `#/`, `#/app/checkout?selected=<id>`, `#/flow/<id>`, `#/?show=attention`… */
export function toHash(w: Whereabouts): string {
  const p = w.place;
  const path = p.kind === "overview" ? "" : p.kind === "cleanup" || p.kind === "design" ? p.kind : `${p.kind}/${enc(p.kind === "app" ? p.name : p.id)}`;
  const query = new URLSearchParams();
  if (w.selected) query.set("selected", w.selected);
  if (w.attention) query.set("show", "attention");
  if (w.group) query.set("group", w.group);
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
    const group = query.get("group");
    return { place, selected: query.get("selected"), attention, ...(group ? { group } : {}), ...(line ? { line } : {}), ...env };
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
  return { place: p, selected: kept, attention: w.attention, ...groupIn(w), ...(w.line ? { line: w.line } : {}), ...envOf(w) };
}

export const samePlace = (a: Place, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A way back: what was opened from somewhere else (a list, an app, a component, Find), and where that was. */
export interface Way {
  /** The place opened: the way holds while that is shown. Null for a component found: it holds while that is open. */
  place: Place | null;
  /** The component found, or the one the place opened on: closing it goes straight back. */
  node: string | null;
  origin: Whereabouts;
  /** What was open there, as the way back is labelled; null for the account alone. */
  said: string | null;
  /** The view of the diagram kept there, by name. */
  view: string;
  /** Opened from another component's panel, or a line's, following what it talks to. */
  followed?: true;
}

/** A step of history: where it is, and the ways back from it, the last one first to take. */
export interface Step {
  here: Whereabouts;
  ways: Way[];
}

/**
 * The ways back that still hold at `w`: those up to the last one whose place is shown, or whose component
 * is open. Once a place shows anything but the component it opened on, that one closes as any other.
 */
export function waysAt(ways: Way[], w: Whereabouts): Way[] {
  const holds = (x: Way) => (x.place ? samePlace(x.place, w.place) : x.node === w.selected);
  let n = ways.length;
  while (n > 0 && !holds(ways[n - 1])) n -= 1;
  const held = ways.slice(0, n);
  const last = held.at(-1);
  return last?.place && last.node && last.node !== w.selected ? [...held.slice(0, -1), { ...last, node: null }] : held;
}

/** The ways back a history entry carries: one from before, or typed in the address bar, has none. */
export const waysIn = (state: unknown): Way[] => (state as { ways?: Way[] } | null)?.ways ?? [];

/** Whether closing the component open takes this way, rather than showing the place behind it. */
export const goesStraightBack = (way: Way | null | undefined, w: Whereabouts): boolean => !!way && !!w.selected && way.node === w.selected;

/** The view kept where a step lands, when it is where one of the `ways` of the step left started (Escape, a way back or Back). */
export function viewBackTo(ways: Way[], to: Step): string | null {
  const way = ways[to.ways.length];
  return way && toHash(way.origin) === toHash(to.here) && to.ways.every((x, i) => x.view === ways[i].view) ? way.view : null;
}

/**
 * What Escape closes: a line's panel, the component's, the list of its group, then what needs attention, then
 * the flow or app. What was opened from somewhere else (`way`) goes back there, as its back link does.
 */
export function stepBack(w: Whereabouts, way: Way | null = null): Whereabouts | null {
  if (w.line) return withoutLine(w);
  if (way && goesStraightBack(way, w)) return way.origin;
  if (w.selected) return { ...w, selected: null };
  if (w.group) return picking(w, null);
  // Opened over a flow or an app, the list closes back to it, as its × does.
  if (w.attention) return { ...w, attention: false };
  if (way) return way.origin;
  // A drawing is left from its panel's ×, never by a stray Escape.
  if (w.place.kind === "design") return null;
  if (w.place.kind !== "overview") return HOME;
  return null;
}

/**
 * Letting go of a component (its panel's ×, a click on nothing): what following links led to closes
 * with the component they were followed from, however many there were, as closing that one would.
 */
export function lettingGo({ here, ways }: Step): Step {
  let under = ways.length;
  while (under > 0 && ways[under - 1].followed) under -= 1;
  const first = withoutLine(under < ways.length ? { ...ways[under].origin, ...envOf(here) } : here);
  const held = ways.slice(0, under);
  const way = held.at(-1);
  if (way && goesStraightBack(way, first)) return { here: way.origin, ways: held.slice(0, -1) };
  const to = picking(first, null);
  return { here: to, ways: waysAt(held, to) };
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
  /** A group's list, by the name its tile shows. */
  group: string | null;
  /** What needs attention. */
  attention: boolean;
  /** The flow shown, by name. */
  flow: string | null;
  cleanup: boolean;
  /** The app shown, by name. */
  app: string | null;
}

export type Panel = "connection" | "details" | "group" | "attention" | "steps" | "cleanup" | "app" | null;

/** The panel shown: the most specific thing open, a line, then a component, its group, the list, then the place. */
export function panelFor(o: Opened): Panel {
  if (o.designing) return null;
  if (o.line) return "connection";
  if (o.selected) return "details";
  if (o.group) return "group";
  if (o.attention) return "attention";
  if (o.flow) return "steps";
  if (o.cleanup) return "cleanup";
  return o.app ? "app" : null;
}

/** Where closing a component's, a line's or a group's panel goes back to, said on the way back. */
export function backTo(o: Opened): string | null {
  if (o.group && panelFor(o) !== "group") return o.group;
  if (o.attention) return "What needs attention";
  if (o.flow) return `Steps of ${o.flow}`;
  if (o.cleanup) return "Probably not needed";
  return o.app;
}

/**
 * The place a component found opens in: the one on screen, so closing it goes back there. Over a
 * drawing, which shows nothing of the account, or when its environment is switched to, the whole
 * account; what is probably not needed is of every environment, so its list stays.
 */
export function placeOfFound(p: Place, switching: boolean): Place {
  return p.kind === "design" || (switching && p.kind !== "cleanup") ? { kind: "overview" } : p;
}

/** Whether the place has something in this environment: switching to one without it closes it. */
export function placeIn(ix: Index, flows: Flow[], p: Place, env: string | null): boolean {
  if (p.kind === "flow") return flowsIn(flows, env).some((f) => f.id === p.id);
  if (p.kind === "app") return ix.snap.nodes.some((n) => n.app?.value === p.name && inEnv(n, env));
  return true;
}

/**
 * Where switching to `env` lands: where it was left, if it still has that and nothing was opened
 * since arriving here (`moved`); otherwise the place and the component shown, or the same component
 * of that environment, and the name of what closes. With nothing of it there, where it was left.
 */
export function switchedTo(
  ix: Index,
  flows: Flow[],
  here: Whereabouts,
  env: string | null,
  left?: Whereabouts,
  moved = false,
): { here: Whereabouts; closed: string | null } {
  const has = (id: string | null) => id === null || (!!ix.byId.get(id) && inEnv(ix.byId.get(id)!, env));
  // What is probably not needed is of the whole account: open, it stays open.
  const back = left && here.place.kind !== "cleanup" && placeIn(ix, flows, left.place, env) && has(left.selected) ? left : null;
  if (back && !moved) return { here: back, closed: null };
  const placeKept = placeIn(ix, flows, here.place, env);
  const place = placeKept ? here.place : { kind: "overview" as const };
  const shown = here.selected ? ix.byId.get(here.selected) : undefined;
  const twin = shown && !has(shown.id) ? twinsOf(ix, shown).find((n) => inEnv(n, env)) : undefined;
  const selected = !shown || has(shown.id) ? here.selected : (twin?.id ?? null);
  if (back && place.kind === "overview" && !selected && !here.attention) return { here: back, closed: null };
  const p = here.place;
  const placeName = p.kind === "flow" ? flows.find((f) => f.id === p.id)?.name : p.kind === "app" ? p.name : undefined;
  const closed = !placeKept && placeName ? placeName : shown && !selected ? displayName(shown) : null;
  return { here: { place, selected, attention: here.attention, env }, closed };
}
