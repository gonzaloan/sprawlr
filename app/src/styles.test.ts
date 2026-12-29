import { describe, expect, it } from "vitest";
import css from "./styles.css?raw";

type Tokens = Record<string, string>;
const tokensOf = (block: string): Tokens => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
const [light, dark] = [...css.matchAll(/:root \{([\s\S]*?)\n\s*\}/g)].map((m) => tokensOf(m[1]));
const THEMES: [string, Tokens][] = [["light", light], ["dark", { ...light, ...dark }]];

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** The pairs of `front` on `back` below `least`, said as the person fixing them needs them. */
const tooFaint = (t: Tokens, front: string[], back: string[], least: number) =>
  front.flatMap((f) => back.filter((b) => contrast(t[f], t[b]) < least).map((b) => `${f} on ${b}: ${contrast(t[f], t[b]).toFixed(2)}`));

const TEXT = 4.5;
const MARK = 3;

describe("the colours", () => {
  it("are written once, as tokens", () => {
    const rules = css.slice(css.indexOf("* { box-sizing"));
    expect(rules.match(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])|\brgba?\([^)]*\)/gi) ?? []).toEqual([]);
  });
});

describe.each(THEMES)("the %s colours", (_, t) => {
  it("read as text on every ground", () => {
    expect(tooFaint(t, ["ink", "ink-soft", "muted", "select"], ["ground", "paper", "surface", "canvas"], TEXT)).toEqual([]);
    expect(tooFaint(t, ["warn", "alarm"], ["paper", "surface"], TEXT)).toEqual([]);
    expect(tooFaint(t, ["ink", "select"], ["lit"], TEXT)).toEqual([]);
  });

  it("read as text on a colour", () => {
    expect(contrast(t["on-select"], t.select)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t["on-alarm"], t.alarm)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t.surface, t.warn)).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t["on-mark"], t["l-external"])).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(t["on-box-cloud"], t["box-cloud"])).toBeGreaterThanOrEqual(TEXT);
  });

  it("read as code", () => {
    expect(tooFaint(t, Object.keys(t).filter((k) => k.startsWith("tok-")), ["code"], TEXT)).toEqual([]);
  });

  it("show as marks", () => {
    expect(tooFaint(t, ["ok-mark", "warn-mark", "alarm-mark"], ["paper", "surface", "canvas"], MARK)).toEqual([]);
    expect(tooFaint(t, ["line"], ["canvas", "bed"], MARK)).toEqual([]);
    expect(tooFaint(t, ["on-mark"], Object.keys(t).filter((k) => k.startsWith("l-")), MARK)).toEqual([]);
  });
});
