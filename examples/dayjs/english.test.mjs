import assert from "node:assert/strict";
import { test } from "node:test";
import dayjs from "dayjs";

test("format a receipt using the default locale", () => {
  assert.equal(dayjs("2026-03-15").format("MMMM"), "March");
});
