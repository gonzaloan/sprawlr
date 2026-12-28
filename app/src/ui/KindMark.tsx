import { layerOf, type ArchNode } from "../domain";
import { Drawn } from "./Icon";
import { iconOf } from "./icons";

/** Several resources of different kinds: no kind's icon, no layer's colour. */
export const SeveralMark = () => (
  <span className="mark" data-layer="scope" aria-hidden>
    <Drawn d={iconOf({ type: "several" })} />
  </span>
);

/** What a resource is, as its icon on its layer's colour. */
export function KindMark({ of }: { of: Pick<ArchNode, "kind"> }) {
  return (
    <span className="mark" data-layer={layerOf(of)} aria-hidden>
      <Drawn d={iconOf(of.kind)} />
    </span>
  );
}
