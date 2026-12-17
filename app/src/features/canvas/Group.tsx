import type { Node, NodeProps } from "@xyflow/react";
import { kindInfo, type ArchNode } from "../../domain";
import { Ports } from "./Tile";

export type GroupData = { id: string; label: string; members: ArchNode[]; dim: boolean; level?: "high" | "medium"; onOpen: (id: string) => void };

/** Several components of one kind, as one tile until opened. */
export function Group({ data }: NodeProps<Node<GroupData>>) {
  const k = kindInfo(data.members[0]);
  const bad = data.members.filter((m) => m.health === "alarm" || m.health === "warning").length;
  return (
    <div className={`ctile ctile--group${data.dim ? " is-dim" : ""}`} data-layer={k.layer}>
      <Ports />
      <button className="ctile__body" onClick={() => data.onOpen(data.id)} title="Show each one">
        <span className="res__glyph res__glyph--stack" data-layer={k.layer} aria-hidden>
          {k.glyph}
        </span>
        <span className="ctile__text">
          <span className="ctile__name">{data.label}</span>
          <span className="ctile__kind">{bad ? `${bad} need a look · show each` : "Show each one"}</span>
        </span>
      </button>
      {data.level && <span className={`ctile__level ctile__level--${data.level}`} role="img" aria-label={data.level === "high" ? "One of them needs acting on now" : "One of them needs planning for"} />}
    </div>
  );
}
