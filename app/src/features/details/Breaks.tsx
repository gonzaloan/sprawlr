import { displayName, flowLabel, type Flow, type Index } from "../../domain";
import { Links } from "../../ui/Links";

/** What a failure stops, for sure or perhaps, and what that does to each flow. */
export interface Broken {
  components: string[];
  /** IAM lets them use it, and nothing shows that they do. */
  might: string[];
  stops: Flow[];
  mightStop: Flow[];
  partly: Flow[];
}

interface Props {
  ix: Index;
  breaks: Broken;
  /** What takes work from it and goes on with the rest. */
  unfed: string[];
  env: string | null;
  onSelect: (id: string) => void;
  onFlow: (id: string) => void;
}

/** What stops if a component fails: the components that need it, then what that means for each flow. */
export function Breaks({ ix, breaks: { components, might, stops, mightStop, partly }, unfed, env, onSelect, onFlow }: Props) {
  const named = (ids: string[]) => ids.map((id) => ({ key: id, said: ix.byId.get(id) ? displayName(ix.byId.get(id)!) : id, open: () => onSelect(id) }));
  const flows = (fs: Flow[]) => fs.map((f) => ({ key: f.id, said: flowLabel(f, env), open: () => onFlow(f.id) }));
  return (
    <div className="details__breaks small">
      {components.length > 0 && (
        <p>
          If it fails, {components.length === 1 ? "this stops working" : `these ${components.length} stop working`}: <Links of={named(components)} />.
        </p>
      )}
      {might.length > 0 && (
        <p>
          {components.length === 0 && "If it fails, "}
          <Links of={named(might)} /> might stop working{components.length > 0 && " too"}: IAM lets {might.length === 1 ? "it" : "them"} use this, but nothing shows {might.length === 1 ? "it does" : "they do"}.
        </p>
      )}
      {unfed.length > 0 && (
        <p>
          <Links of={named(unfed)} /> {unfed.length === 1 ? "keeps" : "keep"} working, with nothing more coming from what stopped.
        </p>
      )}
      {stops.length > 0 && (
        <p>
          {stops.length === 1 ? "Flow that stops" : "Flows that stop"}: <Links of={flows(stops)} />.
        </p>
      )}
      {mightStop.length > 0 && (
        <p>
          {mightStop.length === 1 ? "Flow" : "Flows"} that might stop: <Links of={flows(mightStop)} />.
        </p>
      )}
      {partly.length > 0 && (
        <p>
          {partly.length === 1 ? "Flow that goes" : "Flows that go"} on without it: <Links of={flows(partly)} />.
        </p>
      )}
    </div>
  );
}
