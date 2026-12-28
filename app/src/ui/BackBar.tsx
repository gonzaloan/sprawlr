import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** The way back from a panel, by the name of what it goes back to; what else moves from there sits beside it. */
export function BackBar({ to, onBack, children }: { to: string; onBack: () => void; children?: ReactNode }) {
  return (
    <div className="backbar">
      <button className="backbar__to" onClick={onBack} aria-label={`Back to ${to}`}>
        <Icon name="back" /> <span>{to}</span>
      </button>
      {children}
    </div>
  );
}
