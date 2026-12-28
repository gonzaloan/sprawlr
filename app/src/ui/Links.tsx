import { Fragment } from "react";

/** "a, b and c" in a sentence, each a way to open what it names. */
export function Links({ of }: { of: { key: string; said: string; open: () => void }[] }) {
  return of.map((x, i) => (
    <Fragment key={x.key}>
      {i > 0 && (i === of.length - 1 ? " and " : ", ")}
      <button className="linkish" onClick={x.open}>
        {x.said}
      </button>
    </Fragment>
  ));
}
