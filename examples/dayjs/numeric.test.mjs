import assert from "node:assert/strict";
import { test } from "node:test";
import dayjs from "dayjs";

test("keep the numeric date stable", () => {
  assert.equal(dayjs("2026-03-15").format("YYYY-MM-DD"), "2026-03-15");
});
