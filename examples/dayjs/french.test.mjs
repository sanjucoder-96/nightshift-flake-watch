import assert from "node:assert/strict";
import { test } from "node:test";
import dayjs from "dayjs";
import "dayjs/locale/fr.js";

test("format a French invoice", () => {
  dayjs.locale("fr");
  assert.equal(dayjs("2026-03-15").format("MMMM"), "mars");
});
