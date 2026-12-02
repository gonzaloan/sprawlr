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

const EXAMPLE: Record<DesignKind, string> = {
  http_api: "orders-api",
  lambda_function: "create-order",
  sqs_queue: "order-jobs",
  sns_topic: "order-events",
  event_bus: "orders-bus",
  dynamo_table: "orders",
  s3_bucket: "receipts" };
export function AddComponent({ design, onChange }: { design: Design; onChange: Change }) {
  const [kind, setKind] = useState<DesignKind>("lambda_function");
  const [name, setName] = useState("");
  const problem = name ? nameProblem(design, kind, name) : null;
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name || problem) return;
    onChange(addComponent(design, kind, name));
    setName("");
  };
  return (
    <section>
      <h3>Add a component</h3>
      <form className="design__row" onSubmit={add}>
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as DesignKind)}>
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
