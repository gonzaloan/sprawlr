import { Fragment } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { displayName, kindInfo, nameParts, type ArchNode, type TileSignal } from "../../domain";
import type { ChipAt } from "./placement";

export type Signal = TileSignal;

export type TileData = {
  node: ArchNode;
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

const LEVEL = { high: "Act now", medium: "Plan for it" } as const;

const chipClass = (at: ChipAt) => `ctile__chip--${at.edge}-${at.side}`;

/** One component: its mark and name; the panel says the rest. */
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
  ]
    .filter(Boolean)
    .join(" ");
  const said = [
    k.label,
    data.zones,
    s?.level && LEVEL[s.level],
    s?.change === "new" ? "new since the last scan" : s?.change === "changed" ? "changed since the last scan" : null,
    n.health === "alarm" ? "alarm firing" : null,
  ]
    .filter(Boolean)
    .join(", ");
  const zonesAt = data.zonesAt ?? { edge: "top", side: "left", offset: 10 };
  const changeAt = data.changeAt ?? { edge: "bottom", side: "right", offset: 10 };
  return (
    <div className={cls} data-layer={k.layer} title={`${name}: ${said}`}>
      <Ports />
      <button
        className="ctile__body"
        aria-pressed={data.picked}
        aria-label={`${name}, ${said}`}
        onClick={() => data.onPick(n.id)}
      >
        <span className="res__glyph" data-layer={k.layer} aria-hidden>
          {k.glyph}
        </span>
        <span className="ctile__name" aria-hidden>
          {nameParts(name).map((part, i) => (
            <Fragment key={i}>
              {i > 0 && <wbr />}
              {part}
            </Fragment>
          ))}
        </span>
      </button>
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
    </div>
  );
}
