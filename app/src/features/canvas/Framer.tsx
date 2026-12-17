import { useEffect, useRef, type MutableRefObject } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import type { Point } from "./layout";

/** A request to frame part of the diagram; a new `key` asks again. */
export interface Framing {
  ids: string[] | null;
  key: number;
  /** Frame only when the diagram is zoomed out below this: a selection close enough to read stays put. */
  onlyIfBelow?: number;
  /** Remember the view before, so `back` can return to it (a selection, Find). */
  remember?: boolean;
  /** Go back to the view remembered last, unless the person moved the diagram since. */
  back?: boolean;
  /** The component this framing is for: with a sheet over the bottom, it alone is brought close enough to read. */
  focus?: string;
  /** Never framed further out than this: names stay readable, and what doesn't fit starts from the top. */
  least?: number;
  /** A place opened from a list: keep the view on screen, so coming back to the list finds it. */
  keepView?: boolean;
  /** Back to a list: the view kept when it was left, if any (the diagram stays where it is otherwise). */
  restore?: boolean;
  /** With `restore` and no view kept (the list was opened from a link): frame `ids` instead. */
  orFrame?: boolean;
  /** Slide what is framed beside the panel at the zoom on screen, never zooming (a list opening over it). */
  slide?: boolean;
  /** The diagram stays where it is (another list opened from a list: only the view is kept). */
  stay?: boolean;
}

const MARGIN = 32;
/** Room around what is framed for a number or label on a line at its edge. */
const MARK = 18;
/** No place is framed closer than this: a small one (an environment with little in it) doesn't jump in. */
const MAX_ZOOM = 0.85;
const MIN_ZOOM = 0.12;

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

/** The legend along the canvas's bottom: one line, or two when a panel narrows it. */
const legendHeight = () => document.querySelector(".canvas .clegend")?.getBoundingClientRect().height ?? 40;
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

/** Close enough to read a component's name. */
const READ_ZOOM = 0.8;
/** As close as opening a component comes: closer only loses what is around it. */
const READ_MAX = 0.85;
/** As far out as opening a component goes to keep its neighbours beside it: names still read there. */
const NEIGHBOURS_LEAST = 0.6;

/**
 * The view for a component opened (`one`): from far out, close enough to read it and its neighbours
 * (`around`), down to NEIGHBOURS_LEAST so none is cut by the panel, or it alone when they don't fit;
 * already close enough, never further out. It zooms about where the component is on screen, then
 * slides only as much as keeps what is read in the room; when the view on screen was of another
 * layout (`centre`: Find switched the environment), where it was means nothing, and it is centred.
 */
export function readView(around: Box, one: Box, room: Room, now: { x: number; y: number; zoom: number }, centre = false) {
  const [w, h] = [room.width - room.left - room.right, room.height - room.top - room.bottom];
  const fit = Math.min(w / around.w, h / around.h);
  const zoom = !centre && now.zoom >= READ_ZOOM ? now.zoom : fit >= NEIGHBOURS_LEAST ? Math.min(READ_MAX, fit) : READ_ZOOM;
  const box = around.w * zoom <= w && around.h * zoom <= h ? around : one;
  if (centre) return { x: room.left + (w - box.w * zoom) / 2 - box.x * zoom, y: room.top + (h - box.h * zoom) / 2 - box.y * zoom, zoom };
  const [cx, cy] = [one.x + one.w / 2, one.y + one.h / 2];
  // Keep [start, start + size] (in diagram units) between lo and hi on screen, moving as little as it can.
  const within = (pos: number, start: number, size: number, lo: number, hi: number) => {
    const a = start * zoom + pos;
    const b = a + size * zoom;
    if (b - a > hi - lo) return lo + (hi - lo - (b - a)) / 2 - start * zoom;
    return a < lo ? pos + lo - a : b > hi ? pos - (b - hi) : pos;
  };
  return {
    x: within(cx * now.zoom + now.x - cx * zoom, box.x, box.w, room.left, room.width - room.right),
    y: within(cy * now.zoom + now.y - cy * zoom, box.y, box.h, room.top, room.height - room.bottom),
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
  const fit = Math.min(w / box.w, h / box.h);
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

interface Props {
  framing: Framing;
  /** The side panel covers this much of the canvas's right edge. */
  coveredRight: number;
  /** In a narrow window the panel is a sheet over this much of the canvas's bottom edge. */
  coveredBottom: number;
  /** What is lit: when the panel opens over it, the diagram slides it back into view. */
  keepVisible: string[];
  /** The layout of the model on screen is done: a framing asked for meanwhile waits for it. */
  laidOut: boolean;
  /** Set when the person pans or zooms the diagram themselves. */
  userMoved: MutableRefObject<boolean>;
}

/** Frames what was asked for in the part of the canvas the side panel leaves visible. */
export function Framer({ framing, coveredRight, coveredBottom, keepVisible, laidOut, userMoved }: Props) {
  const rf = useReactFlow();
  // Nodes carry their size from the layout; a short wait lets React Flow measure them.
  const ready = useStore((s) => s.nodeLookup.size > 0);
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
  const before = useRef<{ x: number; y: number; zoom: number } | null>(null);
  // Each layout laid out (another environment, a group opened): a view taken on one means nothing on the next.
  const epoch = useRef(0);
  const framedOn = useRef(-1);
  // The view a list was left with (a flow opened from What needs attention), to come back to.
  const listView = useRef<{ view: { x: number; y: number; zoom: number }; on: number } | null>(null);
  useEffect(() => {
    if (laidOut) epoch.current += 1;
  }, [laidOut]);
  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Whether these tiles are all in the part of the canvas the panel leaves visible.
  const inSight = (ids: string[] | null) => {
    if (!ids?.length) return true;
    const b = rf.getNodesBounds(ids);
    const { x, y, zoom } = rf.getViewport();
    const [left, top] = [b.x * zoom + x, b.y * zoom + y];
    return left >= 0 && top >= 0 && left + b.width * zoom <= width - covered.current && top + b.height * zoom <= height - coveredBelow.current;
  };

  // What a framing covers: the components, and the lines between them as drawn (a curve can bulge out).
  const extentOf = (ids: string[] | null): Box => {
    const nodes = ids ?? rf.getNodes().map((n) => n.id);
    const b = rf.getNodesBounds(nodes);
    let [x0, y0, x1, y1] = [b.x, b.y, b.x + b.width, b.y + b.height];
    const inside = new Set(nodes);
    for (const e of rf.getEdges()) {
      if (!inside.has(e.source) || !inside.has(e.target)) continue;
      const pts = (e.data as { points?: Point[] } | undefined)?.points ?? [];
      for (const p of pts.length > 1 ? pts : []) {
        [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
      }
    }
    // Room for a step number on a line at the edge.
    return { x: x0 - MARK, y: y0 - MARK, w: x1 - x0 + 2 * MARK, h: y1 - y0 + 2 * MARK };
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

  useEffect(() => {
    if (!ready || !laidOut || done.current === framing.key) return;
    if (framing.restore) {
      const v = listView.current;
      listView.current = null;
      const kept = v && v.on === epoch.current;
      // Nothing kept to go back to: frame the place, unless the diagram was moved by hand meanwhile.
      if (kept || !framing.orFrame || userMoved.current) {
        done.current = framing.key;
        if (kept) rf.setViewport(v.view, { duration: reduce() ? 0 : 350 });
        return;
      }
    }
    if (framing.keepView) listView.current = { view: rf.getViewport(), on: epoch.current };
    if (framing.stay) {
      done.current = framing.key;
      return;
    }
    if (framing.back) {
      done.current = framing.key;
      const v = before.current;
      before.current = null;
      if (v && !userMoved.current) rf.setViewport(v, { duration: reduce() ? 0 : 350 });
      return;
    }
    // Close enough to read and on screen: it stays put.
    if (framing.onlyIfBelow && rf.getViewport().zoom >= framing.onlyIfBelow && inSight(framing.ids)) {
      done.current = framing.key;
      return;
    }
    if (framing.remember) {
      // A chain of selections returns to where it started, unless the person moved the diagram along
      // the way, or the view on screen was of another layout (Find switched the environment).
      if (framedOn.current !== epoch.current) before.current = null;
      else if (!before.current || userMoved.current) before.current = rf.getViewport();
      userMoved.current = false;
    } else {
      before.current = null;
    }
    // The view on screen was of another layout (Find switched the environment): where things were means nothing.
    const fresh = framedOn.current !== epoch.current;
    framedOn.current = epoch.current;
    framedAt.current = Date.now();
    const t = setTimeout(() => {
      done.current = framing.key;
      framedAt.current = Date.now();
      const room = { width, height, top: Math.max(48, noticeBottom() + 16), left: MARGIN, right: covered.current + MARGIN, bottom: legendHeight() + MARGIN };
      // A component opened (from the diagram, a list or Find) is read with its neighbours, or alone
      // when they don't fit; a sheet over the bottom of a narrow window leaves less room for that.
      const sheet = coveredBelow.current;
      const free = sheet ? { ...room, bottom: sheet + MARGIN } : room;
      const view = framing.focus
        ? readView(extentOf(framing.ids), extentOf([framing.focus]), free, rf.getViewport(), fresh)
        : framing.slide
          ? viewFor(extentOf(framing.ids), free, rf.getViewport().zoom)
          : viewFor(extentOf(framing.ids), free, undefined, framing.least, contextOf(framing.ids));
      rf.setViewport(view, { duration: reduce() ? 0 : 350 });
    }, 120);
    return () => clearTimeout(t);
  }, [rf, ready, laidOut, framing, userMoved]);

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
      if (shift > 0) rf.setViewport({ x: x - shift, y, zoom }, { duration: reduce() ? 0 : 250 });
    }, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rf, ready, key, coveredRight, width]);

  return null;
}
