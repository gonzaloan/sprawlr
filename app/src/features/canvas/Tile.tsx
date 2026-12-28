import { Fragment } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { displayName, fitsIn, kindInfo, linesOf, nameParts, urgencySaid, type ArchNode, type TileSignal } from "../../domain";
import { KindMark } from "../../ui/KindMark";
import type { ChipAt } from "./placement";

export type Signal = TileSignal;

export type TileData = {
  node: ArchNode;
  /** What to call it here: its box may say part of its name. */
  name: string;
  zones?: string;
  /** Where its chips hang: where no line reaches (`chipCorners`). */
  zonesAt?: ChipAt;
  changeAt?: ChipAt;
  shared?: boolean;
  signal?: Signal;
  dim: boolean;
  /** Lit, but secondary: what an app's components talk to. */
  soft: boolean;
  picked: boolean;
  hot: boolean;
  /** It stops working if the component open fails. */
  breaks: boolean;
  onPick: (id: string) => void;
};

export function Ports() {
  return (
    <>
      <Handle type="target" position={Position.Top} className="port" isConnectable={false} />
      <Handle type="source" position={Position.Bottom} className="port" isConnectable={false} />
    </>
  );
}

/** Letters that fit in a line of a tile at full size; a name that needs a third line is set smaller. */
const PER_LINE = 16;
/** Letters that fit in a line of a tile seen from far out, where a name that fits in two is set larger. */
const PER_LINE_FAR = 13;

/** How a name is set on a tile, by its length. */
export const nameClass = (name: string) =>
  `ctile__name${linesOf(name, PER_LINE) > 2 ? " ctile__name--long" : fitsIn(name, PER_LINE_FAR, 2) ? " ctile__name--short" : ""}`;

const chipClass = (at: ChipAt) => `ctile__chip--${at.edge}-${at.side}`;

/** One component: its icon, its name and what it is; the panel says the rest. */
export function Tile({ data }: NodeProps<Node<TileData>>) {
  const n = data.node;
  const k = kindInfo(n);
  const name = displayName(n);
  const s = data.signal;
  const cls = [
    "ctile",
    n.health === "alarm" && "ctile--alarm",
    k.layer === "external" && "ctile--external",
    data.shared && "ctile--shared",
    data.dim && "is-dim",
    data.soft && "is-soft",
    data.picked && "is-picked",
    data.hot && "is-hot",
    data.breaks && "is-breaking",
  ]
    .filter(Boolean)
    .join(" ");
  const said = [
    k.label,
    data.zones,
    s?.level && urgencySaid(s.level),
    s?.change === "new" ? "new since the last scan" : s?.change === "changed" ? "changed since the last scan" : null,
    n.health === "alarm" ? "alarm firing" : null,
    data.breaks ? "stops working" : null,
  ]
    .filter(Boolean)
    .join(", ");
  const zonesAt = data.zonesAt ?? { edge: "top", side: "left", offset: 10 };
  const changeAt = data.changeAt ?? { edge: "bottom", side: "right", offset: 10 };
  return (
    <div className={cls} title={`${name}: ${said}${s?.why ? `\n${s.why}` : ""}`}>
      <Ports />
      <button
        className="ctile__body"
        aria-pressed={data.picked}
        aria-label={`${name}, ${said}${s?.why ? `: ${s.why}` : ""}`}
        onClick={() => data.onPick(n.id)}
      >
        <KindMark of={n} />
        <span className="ctile__text" aria-hidden>
          <span className={nameClass(data.name)}>
            {nameParts(data.name).map((part, i) => (
              <Fragment key={i}>
                {i > 0 && <wbr />}
                {part}
              </Fragment>
            ))}
          </span>
          {/* Close enough to read, what it is under its name; far out the icon says it. */}
          {n.kind.type !== "internet" && <span className="ctile__kind">{k.label}</span>}
        </span>
        {/* Its marks open it too: a red dot is what gets clicked first. */}
        {data.zones && (
          <span className={`ctile__zones ${chipClass(zonesAt)}`} style={{ [zonesAt.side]: zonesAt.offset }} aria-hidden>
            {data.zones}
          </span>
        )}
        {s?.change && (
          <span className={`ctile__change ctile__change--${s.change} ${chipClass(changeAt)}`} style={{ [changeAt.side]: changeAt.offset }} aria-hidden>
            {s.change === "new" ? "New" : "Changed"}
          </span>
        )}
        {s?.level && <span className={`ctile__level ctile__level--${s.level}`} aria-hidden />}
      </button>
    </div>
  );
}
