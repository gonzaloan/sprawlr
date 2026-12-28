import { describe, expect, it } from "vitest";
import { highlight } from "./highlight";

const kinds = (text: string, path: string) => highlight(text, path).filter((t) => t.kind).map((t) => [t.kind, t.text]);

describe("highlighting code", () => {
  it("never changes the text", () => {
    const text = '# a "comment"\nresource "awscc_s3_bucket" "x" {\n  key = "a/${b.c}.zip" # why\n  n = 12\n}\n';
    for (const path of ["a.tf", "a.json", "a.mjs", "README.md", ".gitignore"]) expect(highlight(text, path).map((t) => t.text).join("")).toBe(text);
  });

  it("marks Terraform's blocks, attributes, strings and comments", () => {
    expect(kinds('# Orders\nresource "awscc_sqs_queue" "q" {\n  delay = 30\n}', "terraform/orders.tf")).toEqual([
      ["comment", "# Orders"],
      ["keyword", "resource"],
      ["string", '"awscc_sqs_queue"'],
      ["string", '"q"'],
      ["key", "delay"],
      ["number", "30"],
    ]);
  });

  it("tells JSON's keys from its values", () => {
    expect(kinds('{ "Type": "AWS::SQS::Queue", "Delay": 5, "Fifo": true }', "cloudformation/orders.json")).toEqual([
      ["key", '"Type"'],
      ["string", '"AWS::SQS::Queue"'],
      ["key", '"Delay"'],
      ["number", "5"],
      ["key", '"Fifo"'],
      ["keyword", "true"],
    ]);
  });

  it("marks a function's code", () => {
    expect(kinds('// Runs on nodejs22.x\nexport const handler = async (event) => {\n  return { body: "ok" };\n};', "functions/a/index.mjs")).toEqual([
      ["comment", "// Runs on nodejs22.x"],
      ["keyword", "export"],
      ["keyword", "const"],
      ["keyword", "async"],
      ["keyword", "return"],
      ["key", "body"],
      ["string", '"ok"'],
    ]);
  });

  it("tells a Python function's comments, names and values apart", () => {
    expect(kinds('# Runs on Python 3.14\ndef handler(event, context):\n    raise NotImplementedError("later")\n', "functions/a/index.py")).toEqual([
      ["comment", "# Runs on Python 3.14"],
      ["keyword", "def"],
      ["keyword", "raise"],
      ["string", '"later"'],
    ]);
  });

  it("marks a README's headings and commands, and leaves other text plain", () => {
    expect(kinds("# orders\n\nRun `terraform init` now.\n", "README.md")).toEqual([
      ["keyword", "# orders"],
      ["string", "`terraform init`"],
    ]);
    expect(kinds(".build/\n", "terraform/.gitignore")).toEqual([]);
  });

  it("does not take an address in a string for a comment", () => {
    expect(kinds('x = "https://a.b/c"', "a.tf")).toEqual([["key", "x"], ["string", '"https://a.b/c"']]);
  });
});
