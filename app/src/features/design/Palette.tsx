import { useEffect, useRef, useState, type PointerEvent as Pressed } from "react";
import { createPortal } from "react-dom";
import { DESIGN_KINDS, SNAPSHOT_KIND, type DesignKind } from "../../domain";
import { KindMark } from "../../ui/KindMark";
import { followDrag, tileOf, type At } from "./drag";
import { label } from "./shared";

/** What is at a point of the page: the diagram, and the component there if any. */
function under(at: At): { onto: string | null } | null {
  const el = document.elementFromPoint(at.x, at.y);
  return el?.closest(".linking, .empty--design") ? { onto: tileOf(el)?.dataset.id ?? null } : null;
}

/**
 * Every kind a drawing holds, in sight. A click picks one to name; dragged onto the diagram it is
 * added there, and onto a component, connected to it. A finger scrolls the panel instead.
 */
export function Palette({
  kind,
  onKind,
  onPicked,
  onDrop,
  say,
}: {
  kind: DesignKind;
  onKind: (kind: DesignKind) => void;
  /** Picked with the pointer: its name is what is left to say. */
  onPicked: () => void;
  onDrop: (kind: DesignKind, onto: string | null) => void;
  /** The connection dropping it on a component would draw, in words. */
  say: (kind: DesignKind, onto: string) => string | null;
}) {
  const [held, setHeld] = useState<{ kind: DesignKind; at: At; over: boolean; said: string | null } | null>(null);
  // A click picks a kind and goes on to its name; the arrow keys go through the kinds and stay among them.
  const byPointer = useRef(false);
  const now = useRef({ say, onDrop });
  now.current = { say, onDrop };
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);

  const press = (e: Pressed, held: DesignKind) => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    stop.current = followDrag(
      { x: e.clientX, y: e.clientY },
      {
        onMove: (at) => {
          const there = under(at);
          setHeld({ kind: held, at, over: !!there, said: there?.onto ? now.current.say(held, there.onto) : null });
        },
        onEnd: () => setHeld(null),
        onDrop: (at) => {
          const there = under(at);
          if (there) now.current.onDrop(held, there.onto);
        },
      },
    );
  };

  return (
    <div
      className="palette"
      role="radiogroup"
      aria-label="Kind"
      onPointerDown={() => (byPointer.current = true)}
      onKeyDown={() => (byPointer.current = false)}
    >
      {DESIGN_KINDS.map((k) => (
        <label
          key={k.kind}
          className="palette__kind"
          onPointerDown={(e) => press(e, k.kind)}
          onClick={() => byPointer.current && onPicked()}
        >
          <input type="radio" name="kind" value={k.kind} checked={kind === k.kind} onChange={() => onKind(k.kind)} />
          <KindMark of={{ kind: { type: SNAPSHOT_KIND[k.kind] } }} />
          {k.label}
        </label>
      ))}
      {held &&
        createPortal(
          <div className={`held${held.over ? " is-over" : ""}`} style={{ left: held.at.x, top: held.at.y }}>
            <KindMark of={{ kind: { type: SNAPSHOT_KIND[held.kind] } }} />
            {held.said ?? label(held.kind)}
          </div>,
          document.body,
        )}
    </div>
  );
}
