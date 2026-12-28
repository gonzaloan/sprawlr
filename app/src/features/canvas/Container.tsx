import type { Node, NodeProps } from "@xyflow/react";
import type { BoxKind } from "../../domain";

export type ContainerData = {
  box: BoxKind;
  label: string;
  detail?: string;
  /** How far in from the left its name sits, clear of the lines that enter (`nameOffsets`). */
  nameAt: number;
  /** Something is lit, and none of it is inside. */
  dim: boolean;
  /** Opens the app an app's box holds. */
  onOpen?: () => void;
};

/** AWS Cloud, Region, VPC, subnet tier or app. */
export function Container({ data }: NodeProps<Node<ContainerData>>) {
  return <div className={`cbox cbox--${data.box}${data.dim ? " is-dim" : ""}`} />;
}

/** A box's name, labelled the way AWS diagrams label them. Drawn over the lines that enter the box, so none crosses it out. */
export function ContainerName({ data }: NodeProps<Node<ContainerData>>) {
  const cls = `cbox__label cbox__label--${data.box}${data.dim ? " is-dim" : ""}`;
  if (data.onOpen)
    return (
      <button className={cls} style={{ left: data.nameAt }} onClick={data.onOpen} title={`Open ${data.label}`}>
        {data.label}
      </button>
    );
  return (
    // The detail (account, CIDR, zones) is too small to read at the account's zoom: it is the label's tooltip.
    <div className={cls} style={{ left: data.nameAt }} title={data.detail}>
      {data.label}
    </div>
  );
}
