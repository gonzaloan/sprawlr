import { sinceLabel, type ChangeRow, type Changes } from "../../domain";

/** The settings that changed on what an item is about, beside it: often why. */
export const Changed = ({ rows, since }: { rows: ChangeRow[]; since: Changes }) =>
  rows.map((r) => (
    <span key={r.text} className="insight__changed">
      Changed since {sinceLabel(since)}: {r.text}
    </span>
  ));
