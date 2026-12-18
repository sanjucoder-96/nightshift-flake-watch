import assert from "node:assert/strict";
import { test } from "node:test";
import slugify from "slugify";

test("extend the symbol map", () => {
  slugify.extend({ "☢": "radioactive" });
  assert.equal(slugify("unicode ♥ is ☢"), "unicode-love-is-radioactive");
});
