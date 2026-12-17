import { legendKinds, type CanvasLine } from "../../domain";

/** The kinds of line on the diagram shown and the two marks, in words: a kind not drawn isn't explained. */
export function Legend({ lines }: { lines: CanvasLine[] }) {
  const { waits, later, iamOnly } = legendKinds(lines);
  const line = (cls: string) => (
    <svg width="30" height="8" aria-hidden>
      <line x1="0" y1="4" x2="30" y2="4" className={`clegend__line ${cls}`} />
    </svg>
  );
  return (
    <div className="clegend" role="group" aria-label="Legend">
      {waits && (
        <span className="clegend__row">
          {line("")}
          Waits for the answer
        </span>
      )}
      {later && (
        <span className="clegend__row">
          {line("clegend__line--later")}
          Later, by queue or event
        </span>
      )}
      {iamOnly && (
        <span className="clegend__row">
          {line("clegend__line--iam")}
          Allowed by IAM
        </span>
      )}
      <span className="clegend__row">
        <span className="clegend__dot clegend__dot--high" aria-hidden />
        Act now
        <span className="clegend__dot" aria-hidden />
        Plan for it
      </span>
    </div>
  );
}
