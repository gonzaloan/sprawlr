import { useEffect, useRef, type MutableRefObject } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import type { Point } from "./layout";
import { reducedMotion } from "./motion";
import type { View } from "./zoom";

/** A request to frame part of the diagram; a new `key` asks again. */
export interface Framing {
  ids: string[] | null;
  key: number;
  /** Remember the view before, so `back` can return to it (a selection, Find). */
  remember?: boolean;
  /** Go back to the view remembered last, unless the person moved the diagram since. */
  back?: boolean;
  /** The component this framing is for: read with what it talks to, which stays put when all of it already is. */
  focus?: string;
  /** Read even when it is all in sight already: Find shows where what it found is. */
  always?: boolean;
  /** Never framed further out than this: names stay readable, and what doesn't fit starts from the top. */
  least?: number;
  /** When it doesn't fit at `least`, all of it down to this far out: an account drawn by app, whose apps' names read from there. */
  map?: number;
  /** What to frame instead when `ids` don't fit at `least`: without the internet, far above a big account's apps. */
  core?: string[];
  /** Going back somewhere: the view kept there under this name, or `ids` framed when it means nothing on this layout. */
  restore?: string;
  /** Frame `ids` only while the person hasn't moved the diagram. */
  unlessMoved?: boolean;
  /** Slide what is framed beside the panel (a list opening over it), further out only if its width needs it. */
  slide?: boolean;
  /** Slid no more than it takes to have this component in view, whatever the rest of the framing leaves out. */
  inSight?: string;
  /**
   * What a change to a drawing is about: once the person has moved the diagram, their zoom stays and
   * it slides only as far as shows this; when that doesn't fit, `ids` are framed as usual.
   */
  changed?: string[];
}

const MARGIN = 32;
/** Room around what is framed for a number or label on a line at its edge. */
const MARK = 18;
/** How long the camera takes to get where it goes, and to bring one thing into view. */
const TRAVEL = 350;
const NUDGE = 200;
/** How long the window has to keep its size before the diagram is framed for it. */
const RESIZED = 120;
/** How long the pointer or the focus stays on a step before the diagram moves to show it. */
const REST = 400;
/** No place is framed closer than this: a small one (an environment with little in it) doesn't jump in. */
const MAX_ZOOM = 0.85;
export const MIN_ZOOM = 0.12;

interface Room {
  width: number;
  height: number;
  top: number;
  left: number;
  right: number;
  bottom: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a framing turns into, once it is known where the diagram is. */
export type Move = "frame" | "slide" | "kept" | "back" | "stay";

interface Now {
  /** The view to go back to was kept, on this same layout. */
  kept: boolean;
  /** There is a view to go back to, from before a component was opened. */
  hasBefore: boolean;
  /** The person moved the diagram since it was last framed. */
  moved: boolean;
  /** What the framing is about is all in the part of the canvas in view, close enough to read. */
  readable: boolean;
}

export function moveFor(f: Framing, now: Now): Move {
  if (f.restore && now.kept) return "kept";
  if (f.unlessMoved && now.moved) return "stay";
  if (f.back) return now.hasBefore && !now.moved ? "back" : "stay";
  if (f.focus && !f.always && now.readable) return "stay";
  return f.changed && now.moved ? "slide" : "frame";
}

/**
 * What to frame again when the window changes size: what is framed now, unless opening a component
 * moved nothing (it was in view already), or it was closed; then the place under it, with that
 * component in view. Null when there is nothing to go by.
 */
export function framedAgain(now: Framing, place: Framing | null, zoomedIn: boolean): Framing | null {
  if (zoomedIn || now.slide || (!place && now.remember)) return { ...now, restore: undefined };
  return place && { ...place, restore: undefined, inSight: now.focus ?? place.inSight };
}

/** The legend's button, in the canvas's bottom corner: what is framed stays above it, or beside it when that is enough. */
const legendHeight = () => document.querySelector(".canvas .clegend__key")?.getBoundingClientRect().height ?? 32;
/** The corner its title takes folded, however open it is now: it opens and folds after what is framed, not the other way round. */
const LEGEND_WIDTH = 92;
const legendCorner = (height: number): Box => ({ x: 0, y: height - legendHeight() - 12, w: LEGEND_WIDTH, h: legendHeight() + 12 });
/** Around the legend, what is framed keeps this far. */
const CORNER_GAP = 12;
/** Whether, seen at `view`, none of these is under a corner of the canvas something else takes. */
export const clearOf = (corner: Box, boxes: Box[], view: View): boolean =>
  boxes.every((b) => {
    const [x, y] = [b.x * view.zoom + view.x, b.y * view.zoom + view.y];
    const [right, bottom] = [x + b.w * view.zoom, y + b.h * view.zoom];
    return x > corner.x + corner.w + CORNER_GAP || right < corner.x - CORNER_GAP || y > corner.y + corner.h + CORNER_GAP || bottom < corner.y - CORNER_GAP;
  });
/** The zoom buttons beside an open panel: what is framed doesn't go under them. */
const CONTROLS = 40;
/** How far down the canvas a word over its top (Find switched the environment) reaches: nothing is framed under it. */
const noticeBottom = () => {
  const [notice, canvas] = [document.querySelector(".stage .notice"), document.querySelector(".canvas")];
  return notice && canvas ? notice.getBoundingClientRect().bottom - canvas.getBoundingClientRect().top : 0;
};

/** How much further out a framing goes to show the boxes what it frames sits in whole (a small environment). */
const CONTEXT_RATIO = 0.85;
const union = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
/** Something wide is fitted by its width rather than cut at both ends, but not further out than this. */
const WIDE_FLOOR = 0.45;
/** As far out as an account drawn by app is shown whole: its apps' names, which grow as it goes out, still read. */
export const MAP_LEAST = 0.2;

const zoomToFit = (box: Box, room: Room) => Math.min((room.width - room.left - room.right) / box.w, (room.height - room.top - room.bottom) / box.h);

/** What a place's framing shows: all of it, or its `core` when all of it would be too small to read. */
export const framedOf = (all: Box, core: Box | undefined, room: Room, least = MIN_ZOOM): Box => (core && zoomToFit(all, room) < least ? core : all);

/** How far out a framing goes at most: `least`, or as far as a map of apps still reads when it doesn't fit there. */
export const farthestFor = (box: Box, room: Room, { least, map }: Pick<Framing, "least" | "map">): number | undefined =>
  map && least && zoomToFit(box, room) < least ? map : least;

/** Where [start, start + size] (in diagram units) sits between lo and hi on screen, moving as little as it can from `pos`. */
const within = (pos: number, zoom: number, start: number, size: number, lo: number, hi: number) => {
  const a = start * zoom + pos;
  const b = a + size * zoom;
  if (b - a > hi - lo) return lo + (hi - lo - (b - a)) / 2 - start * zoom;
  return a < lo ? pos + lo - a : b > hi ? pos - (b - hi) : pos;
};

/** The view with `box` in the room, at the zoom on screen and slid no more than it takes; none when it doesn't fit. */
export function slideIn(box: Box, room: Room, now: View): View | null {
  const { zoom } = now;
  if (box.w * zoom > room.width - room.left - room.right || box.h * zoom > room.height - room.top - room.bottom) return null;
  return {
    x: within(now.x, zoom, box.x, box.w, room.left, room.width - room.right),
    y: within(now.y, zoom, box.y, box.h, room.top, room.height - room.bottom),
    zoom,
  };
}

/** The view for a step lit while where it goes (`to`) is out of view: with where it comes from, or alone when both don't fit. None when it is in view. */
export function stepIn(from: Box, to: Box, room: Room, now: View): View | null {
  const alone = slideIn(to, room, now);
  if (!alone || (alone.x === now.x && alone.y === now.y)) return null;
  return slideIn(union(from, to), room, now) ?? alone;
}

/** Close enough to read a component's name. */
const READ_ZOOM = 0.8;
/** As close as opening a component comes: closer only loses what is around it. */
const READ_MAX = 0.85;
/** As far out as opening a component goes to keep its neighbours beside it: names still read there. */
const NEIGHBOURS_LEAST = 0.6;

interface Reading {
  /** The view on screen was of another layout (Find switched the environment): where things were means nothing. */
  centre?: boolean;
  /** The person set the zoom on screen themselves. */
  theirs?: boolean;
  /** Another component was open: this one is read at the same zoom when it can be. */
  reading?: boolean;
}

/**
 * The view for a component opened (`one`) with what it talks to (`around`): close enough to read
 * them all, down to NEIGHBOURS_LEAST. From one component to the next it only goes further out, and
 * only as far as that takes; a zoom the person chose stays while names read at it. It zooms about
 * where the component is on screen, then slides only as much as keeps them in the room. When they
 * don't fit, what is cut is shared between both sides, and the component is always in view.
 */
export function readView(around: Box, one: Box, room: Room, now: View, { centre, theirs, reading }: Reading = {}) {
  const [w, h] = [room.width - room.left - room.right, room.height - room.top - room.bottom];
  const best = Math.max(NEIGHBOURS_LEAST, Math.min(READ_MAX, w / around.w, h / around.h));
  const readable = !centre && now.zoom >= (reading ? NEIGHBOURS_LEAST : READ_ZOOM);
  const zoom = !readable ? best : theirs ? now.zoom : Math.min(now.zoom, best);
  const along = (pos: number, start: "x" | "y", size: "w" | "h", lo: number, hi: number) => {
    const middle = one[start] + one[size] / 2;
    const from = centre ? lo + (hi - lo - around[size] * zoom) / 2 - around[start] * zoom : middle * now.zoom + pos - middle * zoom;
    return within(within(from, zoom, around[start], around[size], lo, hi), zoom, one[start], one[size], lo, hi);
  };
  return {
    x: along(now.x, "x", "w", room.left, room.width - room.right),
    y: along(now.y, "y", "h", room.top, room.height - room.bottom),
    zoom,
  };
}

/**
 * The view that shows `box` as large as it fits (or at `zoomAt`) in the canvas less the room around
 * it, centred there. Not below `least`: something tall then starts from its top, where a flow enters, and
 * something wide is fitted by its width, down to WIDE_FLOOR. The boxes it sits in (`context`) are
 * shown whole when that takes it at most a little further out, rather than cut one at an edge.
 */
export function viewFor(
  box: Box,
  room: Room,
  zoomAt?: number,
  least = MIN_ZOOM,
  context?: Box,
) {
  const [w, h] = [room.width - room.left - room.right, room.height - room.top - room.bottom];
  const fit = zoomToFit(box, room);
  const zoom =
    zoomAt ??
    (fit >= least ? Math.min(MAX_ZOOM, fit)
    : box.w * least <= w ? least // tall: read from the top down
    : Math.max(Math.min(WIDE_FLOOR, least), Math.min(least, w / box.w))); // wide: its whole width, as far as names allow
  // The boxes around, whole, if that takes it at most a little further out (never below `least`); with
  // what is framed, in case a line bulges out of them.
  const around = context && union(box, context);
  const whole = around && !zoomAt ? Math.min(zoom, w / around.w, h / around.h) : 0;
  const [shown, at] = around && whole >= least && whole >= CONTEXT_RATIO * zoom ? [around, whole] : [box, zoom];
  const top = shown.h * at > h ? room.top : room.top + (h - shown.h * at) / 2;
  return { x: room.left + (w - shown.w * at) / 2 - shown.x * at, y: top - shown.y * at, zoom: at };
}

/**
 * The whole account beside a list that opens over it: at the zoom on screen, or as far out as its
 * width needs, so what an item lights is in view. A map of apps, further out already, stays whole.
 * A zoom the person chose (`theirs`) stays.
 */
export function besideList(box: Box, room: Room, now: View, theirs: boolean): View {
  const fit = (room.width - room.left - room.right) / box.w;
  const floor = now.zoom < WIDE_FLOOR ? MAP_LEAST : WIDE_FLOOR;
  return viewFor(box, room, theirs ? now.zoom : Math.min(now.zoom, Math.max(floor, fit)));
}

interface Props {
  framing: Framing;
  /** Set here to keep the view on screen under a name, for a framing to `restore`. */
  keeper?: MutableRefObject<(name: string) => void>;
  /** The side panel covers this much of the canvas's right edge. */
  coveredRight: number;
  /** In a narrow window the panel is a sheet over this much of the canvas's bottom edge. */
  coveredBottom: number;
  /** What is lit: when the panel opens over it, the diagram slides it back into view. */
  keepVisible: string[];
  /** The step of a flow lit from its list, by the components it joins: once rested on, it is brought into view if it isn't. */
  step: { from: string; to: string } | null;
  /** The layout of the model on screen is done: a framing asked for meanwhile waits for it. */
  laidOut: boolean;
  /** Set when the person pans or zooms the diagram themselves. */
  userMoved: MutableRefObject<boolean>;
  /** The zoom the camera is about to go to and how long it takes, said before it moves: what depends on it settles once. */
  onAim: (zoom: number, duration: number) => void;
  /** The diagram is where it was asked to be (until then it isn't shown, so it never opens out of place), with this much free on its left. */
  onFramed: (freeLeft: number) => void;
}

/** Frames what was asked for in the part of the canvas the side panel leaves visible. */
export function Framer({ framing, keeper, coveredRight, coveredBottom, keepVisible, step, laidOut, userMoved, onAim, onFramed }: Props) {
  const rf = useReactFlow();
  // Nodes carry their size from the layout; the canvas has to be measured before anything fits in it.
  const ready = useStore((s) => s.nodeLookup.size > 0 && s.width > 0 && s.height > 0);
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  const covered = useRef(coveredRight);
  covered.current = coveredRight;
  const coveredBelow = useRef(coveredBottom);
  coveredBelow.current = coveredBottom;
  // When the diagram was last framed: sliding it sideways meanwhile would undo the framing's zoom.
  const framedAt = useRef(0);
  // Each request frames once, when its diagram is laid out; a later layout (a group opened) keeps the view.
  const done = useRef<number | null>(null);
  // The view before a zoom to read a selection: closing the selection goes back to it.
  const before = useRef<View | null>(null);
  // The place framed last, under whatever was opened over it since: on which layout, whether no panel
  // covered it, and how far down the word over it reached.
  const home = useRef<{ framing: Framing; on: string; bare: boolean; noticeTo: number } | null>(null);
  // A view means nothing on another layout (another environment's), and the same again on one laid out alike
  // (an environment come back to, a refresh that changed nothing drawn): a layout is told by where everything is.
  const layoutNow = () => rf.getNodes().map((n) => `${n.id}@${n.position.x},${n.position.y}`).join("|");
  const framedOn = useRef("");
  // The views kept to come back to, by name, each with the one before a component was opened there.
  const kept = useRef(new Map<string, { view: View; before: View | null; moved: boolean; on: string }>());
  // Where the camera is going, while it gets there: that is the view to keep, not one on the way.
  const aim = useRef<{ view: View; until: number } | null>(null);
  useEffect(() => {
    if (!keeper) return;
    keeper.current = (name) => {
      const view = aim.current && Date.now() < aim.current.until ? aim.current.view : rf.getViewport();
      kept.current.set(name, { view, before: before.current, moved: userMoved.current, on: layoutNow() });
    };
    return () => {
      keeper.current = () => {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keeper, rf, userMoved]);
  // The first view is not a move: the diagram opens there.
  const opened = useRef(false);
  const go = (view: View, duration = TRAVEL) => {
    framedAt.current = Date.now();
    const takes = !opened.current || reducedMotion() ? 0 : duration;
    aim.current = { view, until: Date.now() + takes };
    onAim(view.zoom, takes);
    rf.setViewport(view, { duration: takes });
  };
  const settle = (view: View | null, duration?: number) => {
    if (view) go(view, duration);
    done.current = framing.key;
    opened.current = true;
    const { x, zoom } = view ?? rf.getViewport();
    onFramed(rf.getNodesBounds(rf.getNodes()).x * zoom + x);
  };
  // The part of the canvas nothing covers. A sheet over the bottom of a narrow window leaves less of it.
  const roomNow = (bare = false, noticeTo = noticeBottom()): Room => ({
    width,
    height,
    top: Math.max(MARGIN, noticeTo + 16),
    left: MARGIN,
    right: (covered.current && !bare ? covered.current + CONTROLS : 0) + MARGIN,
    bottom: ((!bare && coveredBelow.current) || legendHeight()) + MARGIN,
  });
  // Whether these tiles are all in the part of the canvas the panel leaves visible.
  const inSight = (ids: string[] | null) => {
    if (!ids?.length) return true;
    const b = rf.getNodesBounds(ids);
    const { x, y, zoom } = rf.getViewport();
    const [left, top] = [b.x * zoom + x, b.y * zoom + y];
    return left >= 0 && top >= 0 && left + b.width * zoom <= width - covered.current && top + b.height * zoom <= height - coveredBelow.current;
  };

  // What a framing covers: the components, and the lines between them as drawn (a curve can bulge out).
  const drawnOf = (ids: string[] | null): Box[] => {
    const nodes = ids ?? rf.getNodes().map((n) => n.id);
    const inside = new Set(nodes);
    const lines = rf.getEdges().filter((e) => inside.has(e.source) && inside.has(e.target));
    const runs = lines.flatMap((e) => {
      const pts = (e.data as { points?: Point[] } | undefined)?.points ?? [];
      return pts.slice(1).map((p, i) => ({ x: Math.min(p.x, pts[i].x), y: Math.min(p.y, pts[i].y), w: Math.abs(p.x - pts[i].x), h: Math.abs(p.y - pts[i].y) }));
    });
    const tiles = nodes.map((id) => rf.getNodesBounds([id])).map((b) => ({ x: b.x, y: b.y, w: b.width, h: b.height }));
    return [...tiles, ...runs];
  };
  const extentOf = (ids: string[] | null): Box => {
    const drawn = drawnOf(ids);
    const all = drawn.length ? drawn.reduce(union) : { x: 0, y: 0, w: 0, h: 0 };
    // Room for a step number on a line at the edge.
    return { x: all.x - MARK, y: all.y - MARK, w: all.w + 2 * MARK, h: all.h + 2 * MARK };
  };
  // The outermost boxes these components sit in (the AWS Cloud), with any that sits in none.
  const contextOf = (ids: string[] | null): Box | undefined => {
    if (!ids?.length) return undefined;
    const outermost = (id: string): string => {
      const parent = rf.getInternalNode(id)?.parentId;
      return parent ? outermost(parent) : id;
    };
    const b = rf.getNodesBounds([...new Set(ids.map(outermost))]);
    return { x: b.x - MARK, y: b.y - MARK, w: b.width + 2 * MARK, h: b.height + 2 * MARK };
  };

  // Where a framing goes in the canvas as it is now.
  const viewOf = (f: Framing, room: Room, now: View, how: { fresh?: boolean; theirs?: boolean; reading?: boolean } = {}): View => {
    const placeIn = (room: Room) => {
      const all = extentOf(f.ids);
      const box = framedOf(all, f.core && extentOf(f.core), room, f.least);
      return viewFor(box, room, undefined, farthestFor(box, room, f), contextOf(box === all ? f.ids : (f.core ?? null)));
    };
    // The legend takes a corner, not the whole foot of the canvas: what is framed goes down beside it when nothing ends up under it.
    const place = () => {
      if (coveredBelow.current) return placeIn(room);
      const beside = placeIn({ ...room, bottom: MARGIN });
      return clearOf(legendCorner(room.height), drawnOf(f.ids), beside) ? beside : placeIn(room);
    };
    // A component opened (from the diagram, a list or Find) is read with its neighbours, or alone when they don't fit.
    const framed = f.focus
      ? readView(extentOf(f.ids), extentOf([f.focus]), room, now, { centre: !!how.fresh, theirs: !!how.theirs, reading: !!how.reading })
      : f.slide
        ? besideList(extentOf(f.ids), room, now, !!how.theirs)
        : place();
    return (f.inSight && slideIn(extentOf([f.inSight]), room, framed)) || framed;
  };

  useEffect(() => {
    if (!ready || !laidOut || done.current === framing.key) return;
    const now = rf.getViewport();
    const layout = layoutNow();
    const back = framing.restore ? kept.current.get(framing.restore) : undefined;
    // Another component was open on this layout, and the person hasn't moved the diagram since.
    const reading = !!before.current && !userMoved.current && framedOn.current === layout;
    const move = moveFor(framing, {
      kept: back?.on === layout,
      hasBefore: !!before.current,
      moved: userMoved.current,
      readable: now.zoom >= (reading ? NEIGHBOURS_LEAST : READ_ZOOM) && inSight(framing.ids),
    });
    const settledHere = () => (home.current = { framing, on: layout, bare: !covered.current && !coveredBelow.current, noticeTo: noticeBottom() });
    if (move === "stay" || move === "back") {
      const view = before.current;
      if (framing.back) before.current = null;
      return settle(move === "back" ? view : null);
    }
    if (move === "kept" && back) {
      before.current = back.before;
      userMoved.current = back.moved;
      framedOn.current = layout;
      settledHere();
      return settle(back.view);
    }
    if (move === "slide") {
      const changed = framing.changed ?? [];
      const anyInSight = () => rf.getNodes().some((n) => inSight([n.id]));
      const view = changed.length ? slideIn(extentOf(changed), roomNow(), now) : anyInSight() ? now : null;
      if (view) return settle(view, NUDGE);
    }
    const theirs = userMoved.current;
    if (framing.remember) {
      // A chain of selections returns to where it started, unless the person moved the diagram along
      // the way, or the view on screen was of another layout (Find switched the environment).
      if (framedOn.current !== layout) before.current = null;
      else if (!before.current || userMoved.current) before.current = now;
      userMoved.current = false;
    } else {
      before.current = null;
      // Framed as asked: only what the person moves from here on is theirs.
      if (!framing.slide) userMoved.current = false;
    }
    // The view on screen was of another layout (Find switched the environment): where things were means nothing.
    const fresh = framedOn.current !== layout;
    framedOn.current = layout;
    if (!framing.remember && !framing.slide) settledHere();
    settle(viewOf(framing, roomNow(), now, { fresh, theirs, reading }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request, not when the canvas or the panel changes size
  }, [rf, ready, laidOut, framing, userMoved]);

  // The window changed size: what was framed is framed again for it, unless the person has moved the
  // diagram since. A view kept for another size is no view to go back to.
  const size = `${width}x${height}`;
  const fits = useRef("");
  const refit = useRef(() => {});
  refit.current = () => {
    const layout = layoutNow();
    const now = rf.getViewport();
    fits.current = size;
    kept.current.clear();
    if (userMoved.current || framedOn.current !== layout) return void (before.current = null);
    const place = home.current?.on === layout ? home.current : null;
    const zoomedIn = !!framing.remember && !!before.current;
    before.current = zoomedIn && place ? viewOf(place.framing, roomNow(place.bare, place.noticeTo), now) : null;
    const again = framedAgain(framing, place?.framing ?? null, zoomedIn);
    if (again) settle(viewOf(again, roomNow(), now), NUDGE);
  };
  useEffect(() => {
    if (!ready || !laidOut || done.current === null || fits.current === size) return;
    if (!fits.current) return void (fits.current = size);
    const t = setTimeout(() => refit.current(), RESIZED);
    return () => clearTimeout(t);
  }, [ready, laidOut, size, framing]);

  // The keyboard reaches components out of view: the diagram brings the one focused in, and no closer.
  const canvas = useStore((s) => s.domNode);
  const bringIn = useRef((_id: string) => {});
  bringIn.current = (id) => {
    if (inSight([id])) return;
    const view = slideIn(extentOf([id]), roomNow(), rf.getViewport());
    if (view) go(view, NUDGE);
  };
  useEffect(() => {
    if (!canvas) return;
    const onTab = (e: KeyboardEvent) => {
      const id = e.key === "Tab" && e.target instanceof HTMLElement && e.target.closest<HTMLElement>(".react-flow__node")?.dataset.id;
      if (id) bringIn.current(id);
    };
    canvas.addEventListener("keyup", onTab);
    return () => canvas.removeEventListener("keyup", onTab);
  }, [canvas]);

  // In a small window a flow doesn't fit whole: a step lit out of view would light nothing. Passing over the list moves nothing.
  const bringStep = useRef((_s: { from: string; to: string }) => {});
  bringStep.current = ({ from, to }) => {
    if (!rf.getInternalNode(from) || !rf.getInternalNode(to)) return;
    const view = stepIn(extentOf([from]), extentOf([to]), roomNow(), rf.getViewport());
    if (view) go(view, NUDGE);
  };
  useEffect(() => {
    if (!step) return;
    const t = setTimeout(() => bringStep.current(step), REST);
    return () => clearTimeout(t);
  }, [step]);

  // A panel that opens over what it explains: slide sideways, never zoom, so nothing jumps.
  const key = keepVisible.join("|");
  useEffect(() => {
    if (!ready || !keepVisible.length || !coveredRight) return;
    const t = setTimeout(() => {
      if (Date.now() - framedAt.current < 800) return;
      const nodes = keepVisible.map((id) => rf.getInternalNode(id)).filter((n) => !!n);
      if (!nodes.length) return;
      const b = rf.getNodesBounds(nodes.map((n) => n!.id));
      const { x, y, zoom } = rf.getViewport();
      const right = b.x * zoom + x + b.width * zoom;
      const left = b.x * zoom + x;
      const room = width - coveredRight - MARGIN;
      if (right <= room) return;
      const shift = Math.min(right - room, left - MARGIN);
      if (shift > 0) rf.setViewport({ x: x - shift, y, zoom }, { duration: reducedMotion() ? 0 : NUDGE });
    }, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rf, ready, key, coveredRight, width]);

  return null;
}
