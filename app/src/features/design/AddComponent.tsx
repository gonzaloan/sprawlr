import { useState, type FormEvent } from "react";
import {
  addComponent,
  DESIGN_KINDS,
  nameProblem,
  typedName,
  type Design,
  type DesignKind,
} from "../../domain";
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
  onAdded: (id: string) => void;
}) {
  const [kind, setKind] = useState<DesignKind>("lambda_function");
  const [name, setName] = useState("");
  const problem = name ? nameProblem(design, kind, name) : null;
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name || problem) return;
    const next = addComponent(design, kind, name);
    onChange(next);
    onAdded(next.components[next.components.length - 1].id);
    setName("");
  };
  return (
    <section>
      <h3>Add a component</h3>
      <form className="design__row" onSubmit={add}>
        <select
          aria-label="Kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as DesignKind)}
        >
          {DESIGN_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
        <input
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
