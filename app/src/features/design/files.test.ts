import { describe, expect, it } from "vitest";
import { fileGroups, firstShown } from "./files";

const file = (path: string) => ({ path, content: "" });
const FILES = ["README.md", "design.json", "terraform/providers.tf", "terraform/code.tf", "terraform/.gitignore", "terraform/orders.tf", "terraform/outputs.tf", "cloudformation/orders.json", "functions/create-order/index.mjs", "functions/audit/index.mjs"].map(file);

describe("the files of a design", () => {
  it("come under what they are, the infrastructure first", () => {
    expect(fileGroups(FILES).map((g) => [g.label, g.files.length])).toEqual([["Terraform", 4], ["CloudFormation", 1], ["Functions", 2], ["README", 1]]);
  });

  it("are named without the folder their group already says", () => {
    const [terraform, , functions] = fileGroups(FILES);
    expect(terraform.files.map((f) => f.name)).toContain("orders.tf");
    expect(functions.files.map((f) => f.name)).toEqual(["create-order", "audit"]);
  });

  it("leave what nobody reads to the download: the drawing itself, and what git ignores", () => {
    const listed = fileGroups(FILES).flatMap((g) => g.files.map((f) => f.path));
    expect(listed).not.toContain("design.json");
    expect(listed).not.toContain("terraform/.gitignore");
  });

  it("leave out the groups a design has nothing in", () => {
    expect(fileGroups([file("README.md"), file("terraform/orders.tf")]).map((g) => g.label)).toEqual(["Terraform", "README"]);
  });

  it("open on the resources, not on what sets them up", () => {
    expect(firstShown(FILES)?.path).toBe("terraform/orders.tf");
    expect(firstShown([file("README.md")])?.path).toBe("README.md");
    expect(firstShown([])).toBeUndefined();
  });
});
