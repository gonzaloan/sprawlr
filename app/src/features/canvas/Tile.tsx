import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { displayName, kindInfo, type ArchNode, type TileSignal } from "../../domain";

export type Signal = TileSignal;

export type TileData = {
  node: ArchNode;
  zones?: string;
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
          {name}
        </span>
      </button>
      {data.zones && (
        <span className="ctile__zones" aria-hidden>
          {data.zones}
        </span>
      )}
      {s?.change && (
        <span className={`ctile__change ctile__change--${s.change}`} aria-hidden>
          {s.change === "new" ? "New" : "Changed"}
        </span>
      )}
      {s?.level && <span className={`ctile__level ctile__level--${s.level}`} aria-hidden />}
    </div>
  );
}
