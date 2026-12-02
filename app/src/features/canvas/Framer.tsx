import { useEffect, useRef, type MutableRefObject } from "react";
import { useReactFlow, useStore } from "@xyflow/react";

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
}

const MARGIN = 32;

interface Props {
  framing: Framing;
  /** The side panel covers this much of the canvas's right edge. */
  coveredRight: number;
  /** What is lit: when the panel opens over it, the diagram slides it back into view. */
  keepVisible: string[];
  /** The layout of the model on screen is done: a framing asked for meanwhile waits for it. */
  laidOut: boolean;
  /** Set when the person pans or zooms the diagram themselves. */
  userMoved: MutableRefObject<boolean>;
}

/** Frames what was asked for in the part of the canvas the side panel leaves visible. */
export function Framer({ framing, coveredRight, keepVisible, laidOut, userMoved }: Props) {
  const rf = useReactFlow();
  // Nodes carry their size from the layout; a short wait lets React Flow measure them.
  const ready = useStore((s) => s.nodeLookup.size > 0);
  const width = useStore((s) => s.width);
  const height = useStore((s) => s.height);
  const covered = useRef(coveredRight);
  covered.current = coveredRight;
  // When the diagram was last framed: sliding it sideways meanwhile would undo the framing's zoom.
  const framedAt = useRef(0);
  // Each request frames once, when its diagram is laid out; a later layout (a group opened) keeps the view.
  const done = useRef<number | null>(null);
  // The view before a zoom to read a selection: closing the selection goes back to it.
  const before = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Whether these tiles are all in the part of the canvas the panel leaves visible.
  const inSight = (ids: string[] | null) => {
    if (!ids?.length) return true;
    const b = rf.getNodesBounds(ids);
    const { x, y, zoom } = rf.getViewport();
    const [left, top] = [b.x * zoom + x, b.y * zoom + y];
    return left >= 0 && top >= 0 && left + b.width * zoom <= width - covered.current && top + b.height * zoom <= height;
  };

  useEffect(() => {
    if (!ready || !laidOut || done.current === framing.key) return;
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
      // A chain of selections returns to where it started, unless the person moved the diagram along the way.
      if (!before.current || userMoved.current) before.current = rf.getViewport();
      userMoved.current = false;
    } else {
      before.current = null;
    }
    framedAt.current = Date.now();
    const t = setTimeout(() => {
      done.current = framing.key;
      framedAt.current = Date.now();
      rf.fitView({
        nodes: framing.ids?.map((id) => ({ id })),
        // The legend runs along the bottom, on two lines when a panel narrows it: keep what is framed above it.
        padding: { top: "48px", left: `${MARGIN}px`, bottom: covered.current ? "84px" : "48px", right: `${covered.current + MARGIN}px` },
        maxZoom: 1.1,
        duration: reduce() ? 0 : 350,
      });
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
