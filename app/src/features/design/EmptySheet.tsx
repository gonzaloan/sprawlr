import { SNAPSHOT_KIND, type DesignKind } from "../../domain";
import { KindMark } from "../../ui/KindMark";

/** The shape most services take, faintly, on a sheet nothing is drawn on yet. */
const SHAPE: DesignKind[] = ["http_api", "lambda_function", "dynamo_table"];

export function EmptySheet() {
  return (
    <div className="empty empty--design">
      <div>
        <div className="ghost" aria-hidden>
          {SHAPE.map((kind) => (
            <span key={kind} className="ghost__tile">
              <KindMark of={{ kind: { type: SNAPSHOT_KIND[kind] } }} />
              <i />
            </span>
          ))}
        </div>
        <p>Add a component to start: an API, a function, a queue, a table…</p>
      </div>
    </div>
  );
}
