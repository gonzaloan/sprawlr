import { useRef, useState, type FormEvent } from "react";
import {
  addComponent,
  dropComponent,
  nameProblem,
  typedName,
  type Design,
  type DesignKind,
} from "../../domain";
import { Palette } from "./Palette";
import { AWS_NAME, type Change } from "./shared";

// Names unlike the example design's (orders), so its code never reads as this drawing's.
const EXAMPLE: Record<DesignKind, string> = {
  http_api: "signup-api",
  lambda_function: "create-user",
  sqs_queue: "welcome-jobs",
  sns_topic: "user-events",
  event_bus: "users-bus",
  dynamo_table: "users",
  s3_bucket: "avatars",
};

/** Adds a component and picks it, so connecting it is the next thing on the panel. */
export function AddComponent({
  design,
  onChange,
  onAdded,
}: {
  design: Design;
  onChange: Change;
  /** `unnamed` when it was dropped on the diagram: its name is still to be typed. */
  onAdded: (id: string, unnamed?: boolean) => void;
}) {
  const [kind, setKind] = useState<DesignKind>("lambda_function");
  const [name, setName] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  const problem = name ? nameProblem(design, kind, name) : null;
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name || problem) return;
    const next = addComponent(design, kind, name);
    onChange(next);
    onAdded(next.components[next.components.length - 1].id);
    setName("");
  };
  const drop = (dropped: DesignKind, onto: string | null) => {
    const next = dropComponent(design, dropped, onto);
    onChange(next.design);
    onAdded(next.id, true);
  };
  return (
    <section>
      <h3>
        Add a component
        <span className="muted with-mouse"> Pick one and name it, or drag it onto the diagram</span>
      </h3>
      <form className="design__add" onSubmit={add}>
        <Palette
          kind={kind}
          onKind={setKind}
          onPicked={() => nameField.current?.focus()}
          onDrop={drop}
          say={(k, onto) => dropComponent(design, k, onto).said}
        />
        <input
          ref={nameField}
          {...AWS_NAME}
          aria-label="Name"
          className="design__grow"
          value={name}
          placeholder={`Name, e.g. ${EXAMPLE[kind]}`}
          onChange={(e) => setName(typedName(e.target.value))}
          aria-invalid={!!problem || undefined}
        />
        <button className="btn btn--small" disabled={!name || !!problem}>
          Add
        </button>
      </form>
      {problem && (
        <p className="design__problem small" aria-live="polite">
          {problem}
        </p>
      )}
    </section>
  );
}
