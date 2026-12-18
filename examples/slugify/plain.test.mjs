import assert from "node:assert/strict";
import { test } from "node:test";
import slugify from "slugify";

test("replace a space with a dash", () => {
  assert.equal(slugify("Hello World"), "Hello-World");
});
