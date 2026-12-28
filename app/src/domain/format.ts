// Numbers as people read them.

export function fmtValue(v: number | null | undefined, unit: string): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "no data";
  const n = (x: number) =>
    Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : Math.abs(x) >= 1e4 ? `${Math.round(x / 1e3)}k` : Math.abs(x) >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : Math.abs(x - Math.round(x)) < 0.05 ? `${Math.round(x)}` : x.toFixed(1);
  if (unit === "ms" && v >= 1000) return `${(v / 1000).toFixed(1)} s`;
  // Hundreds of milliseconds read whole, as the attention list writes them.
  if (unit === "ms" && v >= 100) return `${Math.round(v)} ms`;
  if (unit === "bytes") return v >= 1e9 ? `${(v / 1e9).toFixed(1)} GB` : v >= 1e6 ? `${(v / 1e6).toFixed(1)} MB` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} KB` : `${Math.round(v)} B`;
  if (unit === "count") return n(v);
  if (unit === "%") return `${n(v)}%`;
  return `${n(v)} ${unit}`;
}

/** Headroom rounded down (the safe reading): two decimals below 2× where it matters, one above. */
export const fmtX = (h: number) =>
  h < 2 ? `${(Math.floor(h * 100) / 100).toFixed(2)}×`
  : h < 10 ? `${(Math.floor(h * 10) / 10).toFixed(1)}×`
  : h < 100 ? `${Math.floor(h)}×`
  : "more than 100×";

export function fmtCount(v: number | null | undefined): string {
  return v === null || v === undefined ? "unknown" : fmtValue(v, "count");
}

/** A phrase that starts a sentence (a capacity's basis): "about 0.7…" → "About 0.7…". Never a resource's name. */
export const sentence = (phrase: string) => phrase.charAt(0).toUpperCase() + phrase.slice(1);

/** The numbers of the steps one line carries: "4, 5", and a run of three or more by its ends, "3–11". */
export function stepsSaid(steps: number[]): string {
  const runs = steps.reduce<number[][]>((out, n) => {
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === n - 1) last.push(n);
    else out.push([n]);
    return out;
  }, []);
  return runs.map((r) => (r.length > 2 ? `${r[0]}–${r[r.length - 1]}` : r.join(", "))).join(", ");
}

/** "a", "a and b", "a, b and c". */
export function nameList(names: string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * A name in the pieces it may wrap between: after a dot, an underscore or a slash, and between
 * the words of a camelCase name. Hyphens wrap by themselves. Never inside a word.
 */
export const nameParts = (name: string): string[] => name.split(/(?<=[._/])|(?<=[a-z0-9])(?=[A-Z])/).filter(Boolean);

/** A name's words: what never breaks across two lines. */
const wordsOf = (name: string): string[] => nameParts(name).flatMap((p) => p.split(/(?<=-)/));

/** How many lines a name takes with `perLine` letters in each, wrapping where it may. */
export function linesOf(name: string, perLine: number): number {
  const pieces = wordsOf(name);
  let lines = 1;
  let used = 0;
  for (const p of pieces) {
    if (used && used + p.length > perLine) {
      lines++;
      used = 0;
    }
    used += p.length;
  }
  return lines;
}

/** Whether a name fits in this many lines of `perLine` letters without breaking a word. */
export const fitsIn = (name: string, perLine: number, lines: number): boolean =>
  linesOf(name, perLine) <= lines && wordsOf(name).every((w) => w.length <= perLine);

/** How many connections are listed: "3", "1 + 2 allowed by IAM", or "2 allowed by IAM" when IAM is all there is. */
export const connectionsCounted = (seen: number, allowed: number) =>
  !allowed ? `${seen}` : seen ? `${seen} + ${allowed} allowed by IAM` : `${allowed} allowed by IAM`;

/** A component's name, with its environment when it isn't the one shown: "report-generator (dev)". */
export const withEnv = (name: string, env: string | undefined) => (env ? `${name} (${env})` : name);
