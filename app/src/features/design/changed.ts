import type { Design } from "../../domain";

type Connection = Design["connections"][number];

const wire = (l: Connection) => `${l.from}>${l.to}|${l.verb}`;

/** The components a change to a drawing is about, still in it: what was added, and the ends of each connection made or removed. */
export function changedIn(before: Design, after: Design): string[] {
  const had = new Set(before.components.map((c) => c.id));
  const [was, is] = [new Set(before.connections.map(wire)), new Set(after.connections.map(wire))];
  const rewired = [...after.connections.filter((l) => !was.has(wire(l))), ...before.connections.filter((l) => !is.has(wire(l)))];
  const ends = new Set(rewired.flatMap((l) => [l.from, l.to]));
  return after.components.filter((c) => !had.has(c.id) || ends.has(c.id)).map((c) => c.id);
}
