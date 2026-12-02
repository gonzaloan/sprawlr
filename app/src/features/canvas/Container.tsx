import type { Node, NodeProps } from "@xyflow/react";
import type { BoxKind } from "../../domain";

export type ContainerData = { box: BoxKind; label: string; detail?: string };

/** AWS Cloud, Region, VPC or subnet tier, labelled the way AWS diagrams label them. */
export function Container({ data }: NodeProps<Node<ContainerData>>) {
  return (
    <div className={`cbox cbox--${data.box}`}>
      {/* The detail (account, CIDR, zones) is too small to read at the account's zoom: it is the label's tooltip. */}
      <div className="cbox__label" title={data.detail}>
        {data.box === "cloud" && <span className="cbox__aws">AWS</span>}
        <strong>{data.label}</strong>
      </div>
    </div>
  );
}
