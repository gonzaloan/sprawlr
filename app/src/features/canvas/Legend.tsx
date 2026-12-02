/** The three kinds of line and the two marks, in words; the button turns every IAM-only connection on. */
export function Legend({ iamOnly, onIamOnly }: { iamOnly: boolean; onIamOnly: (on: boolean) => void }) {
  const line = (cls: string) => (
    <svg width="30" height="8" aria-hidden>
      <line x1="0" y1="4" x2="30" y2="4" className={`clegend__line ${cls}`} />
    </svg>
  );
  return (
    <div className="clegend" role="group" aria-label="Legend">
      <span className="clegend__row">
        {line("")}
        Waits for the answer
      </span>
      <span className="clegend__row">
        {line("clegend__line--later")}
        Later, by queue or event
      </span>
      <span className="clegend__row">
        {line("clegend__line--iam")}
        Only IAM allows it
      </span>
      <button
        className={`clegend__toggle${iamOnly ? " is-on" : ""}`}
        aria-pressed={iamOnly}
        title="Connections a policy permits but nothing configures or was seen doing. Off, only components known from IAM alone show theirs."
        onClick={() => onIamOnly(!iamOnly)}
      >
        All IAM-only connections
      </button>
      <span className="clegend__row">
        <span className="clegend__dot clegend__dot--high" aria-hidden />
        Act now
        <span className="clegend__dot" aria-hidden />
        Plan for it
      </span>
    </div>
  );
}
