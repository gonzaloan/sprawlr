/// <reference types="vite/client" />
// The design generator (crates/sprawlr-wasm) run in the page: the web demo writes a drawing's code
// with the same Rust the desktop app and `sprawlr design` use, with no server. `npm run wasm` builds it.
import type { Design } from "../domain";
import type { DesignCode } from "./backend";

export interface GeneratorExports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  design_code(ptr: number, len: number): number;
}

/** The code for `design`, dated `date`; throws what to change when it can't be written. */
export function askGenerator(x: GeneratorExports, design: Design, date: string): DesignCode {
  const request = new TextEncoder().encode(JSON.stringify({ design, date }));
  const at = x.alloc(request.length);
  new Uint8Array(x.memory.buffer, at, request.length).set(request);
  let answerAt: number;
  try {
    answerAt = x.design_code(at, request.length);
  } catch (e) {
    if (e instanceof WebAssembly.RuntimeError) {
      loaded = null;
      throw new Error("The code generator stopped. Change the drawing or reload the page to try again.");
    }
    throw e;
  } finally {
    try {
      x.dealloc(at, request.length);
    } catch {
      // A module that stopped is dropped whole: what it held goes with it.
    }
  }
  const len = new DataView(x.memory.buffer).getUint32(answerAt, true);
  const text = new TextDecoder().decode(new Uint8Array(x.memory.buffer, answerAt + 4, len));
  x.dealloc(answerAt, 4 + len);
  const answer = JSON.parse(text) as { ok?: DesignCode; error?: string };
  if (!answer.ok) throw new Error(answer.error ?? "The code couldn't be written.");
  return answer.ok;
}

let loaded: Promise<GeneratorExports> | null = null;

/** The module, fetched the first time a design needs it (it isn't part of the page's own script). */
export function generator(): Promise<GeneratorExports> {
  loaded ??= WebAssembly.instantiateStreaming(fetch(`${import.meta.env.BASE_URL}sprawlr-iac.wasm`), {})
    .then(({ instance }) => instance.exports as unknown as GeneratorExports)
    .catch((e) => {
      loaded = null;
      throw new Error(`The code generator didn't load (${e instanceof Error ? e.message : e}). Reload the page to try again.`);
    });
  return loaded;
}
