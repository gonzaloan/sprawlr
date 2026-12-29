import type { Node, NodeProps } from "@xyflow/react";
import { madeOf, type CanvasGroup } from "../../domain";
import { KindMark, SeveralMark } from "../../ui/KindMark";
import { nameClass, Ports } from "./Tile";

export type GroupData = {
  group: CanvasGroup;
  /** Its components, as the diagram calls them. */
  names: string[];
  /** How many of them the flow shown goes through. */
  inFlow: number;
  dim: boolean;
  picked: boolean;
  hot: boolean;
  /** Some of them stop working if the component open fails. */
  breaks: boolean;
  level?: "high" | "medium";
  why?: string;
  onOpen: (id: string) => void;
};

/** What its tile says of a group, under how many of what they are. */
function saidOf({ group, names, inFlow }: GroupData): string {
  if (inFlow) return `${inFlow} of them in this flow`;
  const bad = group.members.filter((m) => m.health === "alarm" || m.health === "warning").length;
  if (bad) return `${bad} ${bad === 1 ? "needs" : "need"} a look`;
  return group.loose ? madeOf(group.members) : names.join(", ");
}

/** Several components as one tile: its panel lists them, and the diagram stays as it is. */
export function Group({ data }: NodeProps<Node<GroupData>>) {
  const { group: g, dim, picked, hot, breaks, level, why } = data;
  const said = saidOf(data);
  const cls = ["ctile", "ctile--group", dim && "is-dim", picked && "is-picked", hot && "is-hot", breaks && "is-breaking"].filter(Boolean).join(" ");
  const mixed = new Set(g.members.map((m) => m.kind.type)).size > 1;
  return (
    <div className={cls} title={`${g.label}: ${said}${why ? `\n${why}` : ""}`}>
      <Ports />
      <button className="ctile__body" aria-pressed={picked} onClick={() => data.onOpen(g.id)}>
        {mixed ? <SeveralMark /> : <KindMark of={g.members[0]} />}
        <span className="ctile__text">
          <span className={nameClass(g.label)}>{g.label}</span>
          <span className="ctile__kind">{said}</span>
        </span>
      </button>
      {level && <span className={`ctile__level ctile__level--${level}`} role="img" aria-label={level === "high" ? "One of them needs acting on now" : "One of them needs planning for"} />}
    </div>
  );
}
