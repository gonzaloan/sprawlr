/** Less than this is a click with an unsteady hand. */
const DRAG = 6;

export interface At {
  x: number;
  y: number;
}

interface Drag {
  onMove: (at: At) => void;
  /** Let go of somewhere, once it was a drag. */
  onDrop: (at: At) => void;
  /** Over, dropped or not: always after a drag that began, before `onDrop`. */
  onEnd: () => void;
}

/** The click a drag ends in is not one. */
function swallowClick() {
  // A palette's kind is a label: stopped but not prevented, the click would still pick it.
  const stop = (c: Event) => (c.stopPropagation(), c.preventDefault());
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, true));
}

/**
 * Follows a press until it is let go: past a few pixels it is a drag, and Escape takes it back.
 * Pointer events, not the browser's own drag and drop, which the desktop app's window keeps for files.
 * Returns how to stop following.
 */
export function followDrag(start: At, drag: Drag): () => void {
  let out = false;
  const at = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", end);
    window.removeEventListener("keydown", onKey, true);
    if (out) drag.onEnd();
  };
  const move = (e: PointerEvent) => {
    const to = at(e);
    if (!out && Math.hypot(to.x - start.x, to.y - start.y) < DRAG) return;
    out = true;
    drag.onMove(to);
  };
  const drop = (e: PointerEvent) => {
    end();
    if (!out) return;
    swallowClick();
    drag.onDrop(at(e));
  };
  const onKey = (k: KeyboardEvent) => {
    if (k.key !== "Escape" || !out) return;
    k.preventDefault();
    k.stopPropagation();
    end();
    window.addEventListener("pointerup", swallowClick, { once: true });
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", drop);
  window.addEventListener("pointercancel", end);
  window.addEventListener("keydown", onKey, true);
  return end;
}

/** The component whose tile holds this element. */
export const tileOf = (el: Element | null): HTMLElement | null => el?.closest<HTMLElement>(".react-flow__node-tile") ?? null;
