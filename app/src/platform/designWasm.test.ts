import { describe, expect, it } from "vitest";
import { askGenerator, type GeneratorExports } from "./designWasm";
import { EXAMPLE_DESIGN } from "../demo/exampleDesign";

/** A stand-in for the module: answers with what it was asked, framed as the module frames it. */
function echo(answer: (request: string) => string): GeneratorExports & { freed: number[] } {
  const memory = { buffer: new ArrayBuffer(1 << 16) } as WebAssembly.Memory;
  let next = 8;
  const freed: number[] = [];
  return {
    memory,
    freed,
    alloc: (len) => ((next += len), next - len),
    dealloc: (ptr) => void freed.push(ptr),
    design_code: (ptr, len) => {
      const request = new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len));
      const body = new TextEncoder().encode(answer(request));
      const at = next;
      next += 4 + body.length;
      new DataView(memory.buffer).setUint32(at, body.length, true);
      new Uint8Array(memory.buffer, at + 4, body.length).set(body);
      return at;
    },
  };
}

// Node's own fs, to read the real module: tests run in Node.
const fs = (await import(/* @vite-ignore */ ["node", "fs"].join(":"))) as { existsSync(p: URL): boolean; readFileSync(p: URL): BufferSource };

describe("the generator in the browser", () => {
  it("hands it the design and the day, and frees what it used", () => {
    let seen = "";
    const x = echo((r) => ((seen = r), JSON.stringify({ ok: { files: [{ path: "README.md", content: "x" }], summary: { resources: 1 } } })));
    const code = askGenerator(x, EXAMPLE_DESIGN, "2026-12-15");
    expect(JSON.parse(seen)).toEqual({ design: EXAMPLE_DESIGN, date: "2026-12-15" });
    expect(code.files[0].path).toBe("README.md");
    expect(x.freed).toHaveLength(2);
  });

  it("turns what it can't write into an error that says why", () => {
    const x = echo(() => JSON.stringify({ error: "A function can't invoke itself." }));
    expect(() => askGenerator(x, EXAMPLE_DESIGN, "2026-12-15")).toThrow("A function can't invoke itself.");
  });

  it("frees the request and says plainly when the module stops", () => {
    const x = echo(() => "");
    x.design_code = () => {
      throw new WebAssembly.RuntimeError("unreachable");
    };
    expect(() => askGenerator(x, EXAMPLE_DESIGN, "2026-12-15")).toThrow("The code generator stopped");
    expect(x.freed).toHaveLength(1);
  });

  // The real module, when `npm run wasm` has built it (read with Node's own fs: tests run in Node).
  const built = new URL("../../public/sprawlr-iac.wasm", import.meta.url);
  it.skipIf(!fs.existsSync(built))("writes the example's code with the real module", async () => {
    const bytes = fs.readFileSync(built);
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const code = askGenerator(instance.exports as unknown as GeneratorExports, EXAMPLE_DESIGN, "2026-12-15");
    expect(code.files.map((f) => f.path)).toContain("cloudformation/orders.json");
    expect(code.summary.resources).toBeGreaterThan(0);
  });
});
