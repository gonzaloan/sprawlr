import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as Pressed, type ReactNode } from "react";
import { followDrag, tileOf, type At } from "./drag";

/** Where a line from the middle of a tile to `to` leaves the tile, so it never runs over its name. */
function edgeOf(b: DOMRect, to: At): At {
  const middle = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const [dx, dy] = [to.x - middle.x, to.y - middle.y];
  const out = Math.max(Math.abs(dx) / (b.width / 2), Math.abs(dy) / (b.height / 2));
  return out <= 1 ? to : { x: middle.x + dx / out, y: middle.y + dy / out };
}

interface Props {
  /** Whether a tile is a component of the drawing: the internet isn't. */
  connects: (id: string) => boolean;
  /** What dropping `from` on `to` would draw, in words, or why it can't. */
  say: (from: string, to: string) => { text: string; ok: boolean };
  /** A component is being dragged; null once it isn't. */
  onDrag: (from: string | null) => void;
  onDrop: (from: string, to: string) => void;
  children: ReactNode;
}

/**
 * Drags a line from one component of the drawing to another. While it is out, it says what it would
 * draw; dropped on nothing, or with Escape, nothing changes. A finger moves the diagram instead: the
 * panel connects what is picked, for it and for the keyboard.
 */
export function DragToConnect(props: Props) {
  const { children } = props;
  const [line, setLine] = useState<{ from: At; to: At; said: { text: string; ok: boolean } | null } | null>(null);
  const stop = useRef(() => {});
  // The drawing can change while a line is out (an undo): what is asked is asked of it as it is.
  const now = useRef(props);
  now.current = props;
  useEffect(() => () => stop.current(), []);

  const press = (e: Pressed) => {
    const tile = e.target instanceof Element ? tileOf(e.target) : null;
    const from = tile?.dataset.id;
    if (!tile || !from || !now.current.connects(from) || e.button !== 0 || e.pointerType === "touch") return;
    const under = (at: At) => {
      const id = tileOf(document.elementFromPoint(at.x, at.y))?.dataset.id;
      return id && id !== from && now.current.connects(id) ? id : null;
    };
    let out = false;
    stop.current = followDrag(
      { x: e.clientX, y: e.clientY },
      {
        onMove: (to) => {
          if (!out) now.current.onDrag(from);
          out = true;
          const over = under(to);
          setLine({ from: edgeOf(tile.getBoundingClientRect(), to), to, said: over ? now.current.say(from, over) : null });
        },
        onEnd: () => {
          setLine(null);
          now.current.onDrag(null);
        },
        onDrop: (at) => {
          const to = under(at);
          if (to) now.current.onDrop(from, to);
        },
      },
    );
  };
  // The diagram pans from wherever it is pressed: not from a component, which is dragged instead.
  const holdStill = (e: MouseEvent) => {
    if (e.button === 0 && e.target instanceof Element && props.connects(tileOf(e.target)?.dataset.id ?? "")) e.stopPropagation();
  };

  return (
    <div className={`linking${line ? " is-out" : ""}`} onPointerDownCapture={press} onMouseDownCapture={holdStill}>
      {children}
      {line && (
        <>
          <svg className="linking__line" aria-hidden>
            <line x1={line.from.x} y1={line.from.y} x2={line.to.x} y2={line.to.y} className={line.said ? (line.said.ok ? "is-ok" : "is-no") : undefined} />
            <circle cx={line.to.x} cy={line.to.y} r={5} className={line.said ? (line.said.ok ? "is-ok" : "is-no") : undefined} />
          </svg>
          {line.said && (
            <span className={`linking__said small${line.said.ok ? "" : " is-no"}`} style={{ left: line.to.x, top: line.to.y }}>
              {line.said.text}
            </span>
          )}
        </>
      )}
    </div>
  );
}
