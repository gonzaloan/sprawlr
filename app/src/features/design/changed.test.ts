import { describe, expect, it } from "vitest";
import { addComponent, connect, disconnect, emptyDesign, removeComponent, renameComponent } from "../../domain";
import { changedIn } from "./changed";

const drawn = connect(addComponent(addComponent(emptyDesign("us-east-1"), "http_api", "api"), "lambda_function", "create"), "c1", "c2", "routes_to");

describe("what a change to a drawing is about", () => {
  it("is the component added", () => {
    expect(changedIn(drawn, addComponent(drawn, "s3_bucket", "files"))).toEqual(["c3"]);
  });

  it("is both ends of a connection made or removed", () => {
    const more = addComponent(drawn, "s3_bucket", "files");
    expect(changedIn(more, connect(more, "c2", "c3", "writes"))).toEqual(["c2", "c3"]);
    expect(changedIn(drawn, disconnect(drawn, 0))).toEqual(["c1", "c2"]);
  });

  it("is what a component removed was connected to, or nothing when it stood alone", () => {
    expect(changedIn(drawn, removeComponent(drawn, "c1"))).toEqual(["c2"]);
    const alone = addComponent(drawn, "s3_bucket", "files");
    expect(changedIn(alone, removeComponent(alone, "c3"))).toEqual([]);
  });

  it("is nothing when only a name changes", () => {
    expect(changedIn(drawn, renameComponent(drawn, "c1", "orders-api"))).toEqual([]);
  });
});
