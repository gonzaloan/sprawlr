import { useState } from "react";
import { legendKinds, type CanvasLine, type TileSignal } from "../../domain";

/** The margin beside the diagram the legend fits in, open (`.clegend` in styles.css). */
export const LEGEND_ROOM = 220;

interface Props {
  lines: CanvasLine[];
  /** What the tiles on it flag. */
  signals: Map<string, TileSignal>;
  /** There is margin beside the diagram for it; otherwise it waits folded, one click away. */
  roomy: boolean;
}

/** The kinds of line on the diagram shown and its marks, in words: a kind not drawn isn't explained. */
export function Legend({ lines, signals, roomy }: Props) {
  // Folded or not by the room there is, until the person says which.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? roomy;
  const { waits, later, iamOnly, isNew, changed } = legendKinds(lines, signals.values());
  const line = (cls: string) => (
    <svg width="30" height="8" aria-hidden>
      <line x1="0" y1="4" x2="30" y2="4" className={`clegend__line ${cls}`} />
    </svg>
  );
  return (
    <div className="clegend">
      <button className="clegend__key" aria-expanded={open} onClick={() => setChosen(!open)}>
        Legend
      </button>
      {open && (
        <ul className="clegend__list">
          {waits && (
            <li>
              {line("")}
              Waits for the answer
            </li>
          )}
          {later && (
            <li>
              {line("clegend__line--later")}
              Later, by queue or event
            </li>
          )}
          {iamOnly && (
            <li>
              {line("clegend__line--iam")}
              Allowed by IAM
            </li>
          )}
          <li>
            <span className="clegend__dot clegend__dot--high" aria-hidden />
            Act now
          </li>
          <li>
            <span className="clegend__dot" aria-hidden />
            Plan for it
          </li>
          {(isNew || changed) && (
            <li className="clegend__changes">
              {isNew && <span className="clegend__chip">New</span>}
              {changed && <span className="clegend__chip clegend__chip--changed">Changed</span>}
              since last scan
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
