import { describe, expect, it } from "vitest";
import { crc32, zip } from "./zip";

const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
const u16 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint16(at, true);

describe("zip", () => {
  it("computes the CRC-32 zip uses", () => {
    expect(crc32(new TextEncoder().encode("hello"))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("stores each file under its path, in a folder, readable back", () => {
    const z = zip("orders", [
      { path: "README.md", content: "hello" },
      { path: "terraform/main.tf", content: "resource {}" },
    ]);
    expect(u32(z, 0)).toBe(0x04034b50);
    const nameLen = u16(z, 26);
    expect(new TextDecoder().decode(z.subarray(30, 30 + nameLen))).toBe("orders/README.md");
    expect(u32(z, 14)).toBe(0x3610a686);
    expect(new TextDecoder().decode(z.subarray(30 + nameLen, 30 + nameLen + 5))).toBe("hello");
    const end = z.length - 22;
    expect(u32(z, end)).toBe(0x06054b50);
    expect(u16(z, end + 10)).toBe(2);
    const central = u32(z, end + 16);
    expect(u32(z, central)).toBe(0x02014b50);
  });
});
