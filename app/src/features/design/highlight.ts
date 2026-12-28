// Colours for the code a design becomes: enough to tell a comment, a name and a value apart at a glance.
// One pass of one pattern per language; what no pattern takes stays as it is.

export type TokenKind = "comment" | "keyword" | "key" | "string" | "number";
export interface Token {
  text: string;
  kind?: TokenKind;
}

type Pattern = [TokenKind, RegExp][];

const STRING = /"(?:\\.|[^"\\\n])*"/;
const NUMBER = /\b\d+(?:\.\d+)?\b/;

const TERRAFORM: Pattern = [
  ["comment", /#[^\n]*/],
  ["string", STRING],
  ["keyword", /\b(?:terraform|required_providers|provider|resource|data|output|variable|locals|module|true|false|null)\b(?=[ \t]*(?:"|\{|$|\n|,|\)))/],
  ["key", /[A-Za-z_][\w-]*(?=[ \t]*=(?!=))/],
  ["number", NUMBER],
];
const JSON_CODE: Pattern = [
  ["key", /"(?:\\.|[^"\\\n])*"(?=\s*:)/],
  ["string", STRING],
  ["keyword", /\b(?:true|false|null)\b/],
  ["number", NUMBER],
];
const SCRIPT: Pattern = [
  ["comment", /\/\/[^\n]*/],
  ["string", /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/],
  ["keyword", /\b(?:import|from|export|const|let|async|await|return|new|if|else|for|of|throw|true|false|null|undefined)\b/],
  ["key", /[A-Za-z_]\w*(?=:)/],
  ["number", NUMBER],
];
const PYTHON: Pattern = [
  ["comment", /#[^\n]*/],
  ["string", STRING],
  ["keyword", /\b(?:import|from|def|return|raise|if|elif|else|for|in|with|as|try|except|None|True|False)\b/],
  ["number", NUMBER],
];
const MARKDOWN: Pattern = [
  ["keyword", /^#{1,6} [^\n]*/m],
  ["string", /`[^`\n]+`/],
];

const languageOf = (path: string): Pattern =>
  path.endsWith(".tf") ? TERRAFORM : path.endsWith(".json") ? JSON_CODE : path.endsWith(".mjs") ? SCRIPT : path.endsWith(".py") ? PYTHON : path.endsWith(".md") ? MARKDOWN : [];

export function highlight(text: string, path: string): Token[] {
  const language = languageOf(path);
  if (!language.length) return [{ text }];
  const any = new RegExp(language.map(([, r]) => `(${r.source})`).join("|"), "gm");
  const out: Token[] = [];
  let at = 0;
  for (const m of text.matchAll(any)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: m[0], kind: language[m.slice(1).findIndex((g) => g !== undefined)][0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
