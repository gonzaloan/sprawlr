import type { ReactNode } from "react";
import type { ArchNode, Flag } from "../domain";
import { Dot } from "./Dot";
import { KindMark } from "./KindMark";

interface Props {
  node: ArchNode;
  name: string;
  /** What is said of it under its name. */
  says?: string;
  /** What the diagram flags it for, with the same dot. */
  flag?: Flag;
  onOpen: () => void;
  /** Points it out on the diagram while it is pointed at here. */
  onHover?: (on: boolean) => void;
  children?: ReactNode;
}

/** A component in a list, a click from its own panel. */
export function Member({ node, name, says, flag, onOpen, onHover, children }: Props) {
  return (
    <li>
      <button
        className="members__item"
        onClick={onOpen}
        onMouseEnter={() => onHover?.(true)}
        onMouseLeave={() => onHover?.(false)}
        onFocus={() => onHover?.(true)}
        onBlur={() => onHover?.(false)}
      >
        <KindMark of={node} />
        <span className="members__text">
          <strong>{name}</strong>
          {says && <span className="muted small">{says}</span>}
        </span>
        {children}
        {flag && <Dot tone={flag.level === "high" ? "alarm" : "warning"} label={flag.why} />}
      </button>
    </li>
  );
}
