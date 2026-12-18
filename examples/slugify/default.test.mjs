import assert from "node:assert/strict";
import { test } from "node:test";
import slugify from "slugify";

test("use the default symbol map", () => {
  assert.equal(slugify("unicode ♥ is ☢"), "unicode-love-is");
});
