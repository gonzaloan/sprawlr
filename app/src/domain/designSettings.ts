// What a drawing may say of a component beyond its name: how a function runs, what a table finds its
// items by, and whether a table or a bucket keeps its past. Mirrors sprawlr-iac's settings.rs: design-settings.json holds what both
// offer and decide, design-checks.json the cases both answer.
import type { ArchNode } from "./types";

/** An attribute a table finds its items by, or orders them by. */
export interface KeyAttribute {
  name: string;
  /** As DynamoDB says it: S, a string; N, a number; B, binary. */
  type: string;
}

export interface DesignSettings {
  runtime?: string;
  memory_mb?: number;
  timeout_s?: number;
  /** A table's point-in-time recovery, a bucket's old versions. */
  recovery?: boolean;
  /** What a table finds its items by: AWS makes the table again to change it. */
  key?: KeyAttribute;
  /** What tells apart, and orders, the items that share a key. */
  sort_key?: KeyAttribute;
}

/** The runtimes a function's code can start in, newest first of each language. */
export const DESIGN_RUNTIMES: readonly { id: string; label: string }[] = [
  { id: "nodejs24.x", label: "Node.js 24" },
  { id: "nodejs22.x", label: "Node.js 22" },
  { id: "python3.14", label: "Python 3.14" },
  { id: "python3.13", label: "Python 3.13" },
  { id: "python3.12", label: "Python 3.12" },
];

/** What the generator decides where the drawing doesn't say. */
export const DESIGN_DEFAULTS = { runtime: DESIGN_RUNTIMES[0].id, memory_mb: 128, timeout_s: 10, key: { name: "id", type: "S" } } as const;

const MEMORY = { least: 128, most: 10_240 };
const TIMEOUT = { least: 1, most: 900 };
const within = (n: number, r: { least: number; most: number }) => Number.isInteger(n) && n >= r.least && n <= r.most;

export const KEY_TYPES: readonly { id: string; label: string }[] = [
  { id: "S", label: "String" },
  { id: "N", label: "Number" },
  { id: "B", label: "Binary" },
];
const KEY_NAME = /^[A-Za-z0-9_.:#@-]{1,255}$/;

/** A key with what was typed or picked in place of what it had: one without a name isn't said. */
export function typedKey(key: KeyAttribute | undefined, change: Partial<KeyAttribute>): KeyAttribute | undefined {
  const next = { name: "", type: "S", ...key, ...change };
  const name = next.name.replace(/[^A-Za-z0-9_.:#@-]/g, "").slice(0, 255);
  return name ? { name, type: next.type } : undefined;
}

/** Why DynamoDB, or the generator, wouldn't take these keys. */
function keyProblem(name: string, s: DesignSettings): string | null {
  const key = s.key ?? DESIGN_DEFAULTS.key;
  for (const k of s.sort_key ? [key, s.sort_key] : [key]) {
    if (!KEY_NAME.test(k.name)) return `"${k.name}" can't be a key of ${name}: use 1 to 255 letters, digits or any of _ - . : # @.`;
    if (!KEY_TYPES.some((t) => t.id === k.type)) return `${name}'s key ${k.name} has to be S (string), N (number) or B (binary).`;
  }
  return s.sort_key?.name === key.name ? `${name}'s key and sort key can't both be ${key.name}.` : null;
}

/** Why AWS wouldn't take a component with these, in the generator's words. */
export function settingsProblem(name: string, s: DesignSettings = {}): string | null {
  const key = keyProblem(name, s);
  if (key) return key;
  const runtime = s.runtime ?? DESIGN_DEFAULTS.runtime;
  if (!DESIGN_RUNTIMES.some((r) => r.id === runtime)) return `${name} runs ${runtime}, which no code can be written for here: use one of ${DESIGN_RUNTIMES.map((r) => r.id).join(", ")}.`;
  if (!within(s.memory_mb ?? DESIGN_DEFAULTS.memory_mb, MEMORY)) return `${name}'s memory has to be ${MEMORY.least} to ${MEMORY.most} MB.`;
  if (!within(s.timeout_s ?? DESIGN_DEFAULTS.timeout_s, TIMEOUT)) return `${name}'s timeout has to be ${TIMEOUT.least} to ${TIMEOUT.most} seconds.`;
  return null;
}

/** Only what is said: a design without settings reads as it always has. */
export function withoutBlanks(s: DesignSettings): DesignSettings | undefined {
  const said = Object.entries(s).filter(([, v]) => v !== undefined && v !== false);
  return said.length ? Object.fromEntries(said) : undefined;
}

/** A key as a file or the scan holds it: a name, and a string unless said otherwise. */
function readKey(v: unknown): KeyAttribute | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { name, type } = v as Record<string, unknown>;
  return typeof name === "string" ? { name, type: typeof type === "string" ? type : "S" } : undefined;
}

/** Settings as a file holds them, dropping what isn't one. A number out of range stays, for the check to name it. */
export function readSettings(v: unknown): DesignSettings | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const s = v as Record<string, unknown>;
  const count = (n: unknown) => (typeof n === "number" ? n : undefined);
  return withoutBlanks({ runtime: typeof s.runtime === "string" ? s.runtime : undefined, memory_mb: count(s.memory_mb), timeout_s: count(s.timeout_s), recovery: s.recovery === true, key: readKey(s.key), sort_key: readKey(s.sort_key) });
}

interface Configured {
  runtime?: string | null;
  memory_mb?: number | null;
  timeout_s?: number | null;
  pitr?: boolean;
  versioning?: boolean;
  env_keys?: string[];
  key?: unknown;
  sort_key?: unknown;
}
const configured = (n: ArchNode) => (n.attrs ?? {}) as Configured;

/** The runtime a drawing gives a function of the account: its own, or the newest of its language. */
const drawnRuntime = (runtime: string) =>
  DESIGN_RUNTIMES.find((r) => r.id === runtime)?.id ?? DESIGN_RUNTIMES.find((r) => r.id.replace(/[\d.x]+$/, "") === runtime.replace(/[\d.x]+$/, ""))?.id;

/** How a component of the account is set up, for the drawing that starts from it. */
export function drawnSettings(n: ArchNode): DesignSettings | undefined {
  const c = configured(n);
  const inRange = (v: number | null | undefined, r: typeof MEMORY) => (v != null && within(v, r) ? v : undefined);
  return withoutBlanks({
    runtime: c.runtime ? drawnRuntime(c.runtime) : undefined,
    memory_mb: inRange(c.memory_mb, MEMORY),
    timeout_s: inRange(c.timeout_s, TIMEOUT),
    recovery: c.pitr === true || c.versioning === true,
    ...drawnKeys(c),
  });
}

/** Its keys, when the drawing can hold them both: half a key would find other items. */
function drawnKeys(c: Configured): Pick<DesignSettings, "key" | "sort_key"> {
  const keys = { key: readKey(c.key), sort_key: readKey(c.sort_key) };
  return keys.key && !keyProblem("", keys) ? keys : {};
}

/** The runtime a function had, when the drawing gives it another. */
export function otherRuntime(n: ArchNode): { had: string; runs: string } | null {
  // The scan reads no runtime from a function that is a container image.
  const { runtime } = configured(n);
  const had = runtime === null ? "a container image" : runtime;
  if (!had || DESIGN_RUNTIMES.some((r) => r.id === had)) return null;
  const runs = drawnRuntime(had) ?? DESIGN_DEFAULTS.runtime;
  return { had, runs: DESIGN_RUNTIMES.find((r) => r.id === runs)!.label };
}

/** The environment variables a function has in the account, by name. */
export const variablesOf = (n: ArchNode): string[] => configured(n).env_keys ?? [];
