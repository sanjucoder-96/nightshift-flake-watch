import assert from "node:assert/strict";
import { test } from "node:test";
import { checkChanges, compareTests, countChangedLines, parseRawDiff, reviewScript } from "../src/guardrails.mjs";

const native = `import assert from "node:assert/strict";
import { test } from "node:test";
test("format a French invoice", () => {
  dayjs.locale("fr");
  assert.equal(dayjs("2026-03-15").format("MMMM"), "mars");
});
`;
const check = '  assert.equal(dayjs("2026-03-15").format("MMMM"), "mars");';
const changedCheck = "changed, moved or removed the line `assert.equal(dayjs(\"2026-03-15\").format(\"MMMM\"), \"mars\");` of the test \"format a French invoice\"";
const vitest = 'it("adds", () => { expect(add(1, 2)).toBe(3); expect(list).toEqual([1, 2]); });';

test("a test may gain cleanup but never lose a test, an expectation or its focus", () => {
  const cleanup = native.replace("() => {\n  dayjs.locale(\"fr\");", "(t) => {\n  dayjs.locale(\"fr\");\n  t.after(() => dayjs.locale(\"en\"));");
  assert.equal(compareTests(native, cleanup), null);
  assert.equal(compareTests(native, native.replace("\"mars\"", "\"March\"")), changedCheck);
  assert.equal(compareTests(native, native.replace(check + "\n", "")), changedCheck);
  assert.equal(compareTests(native, native.replace("test(\"format", "test.skip(\"format")), "skipped or focused a test");
  assert.equal(compareTests(native, native.replace("test(\"format", "test.only(\"format")), "skipped or focused a test");
  assert.equal(compareTests(native, native.replace("\", () =>", "\", { skip: true }, () =>")), "skipped or focused a test");
  assert.equal(compareTests(native, native.replace("dayjs.locale(\"fr\");", "t.skip(); dayjs.locale(\"fr\");")), "skipped or focused a test");
  assert.equal(compareTests(native, native.replace("French invoice", "invoice")), "renamed, removed or reordered a test");
  assert.equal(compareTests(native, native + "\nexport const broken = ;"), "left a test file that does not parse");
  assert.equal(compareTests(native, native.replace("\", () =>", "\", { retry: 3 }, () =>")), "changed how the test \"format a French invoice\" is declared");
});

test("expect chains count as expectations too", () => {
  const changed = line => "changed, moved or removed the line `" + line + "` of the test \"adds\"";
  assert.equal(compareTests(vitest, vitest.replace("toBe(3)", "toBe(4)")), changed("expect(add(1, 2)).toBe(3);"));
  assert.equal(compareTests(vitest, vitest.replace("expect(list).toEqual([1, 2]); ", "")), changed("expect(list).toEqual([1, 2]);"));
  assert.equal(compareTests(vitest, vitest.replace("});", "expect(more).toBe(true); });")), null);
});

test("a weakened assertion is refused however it is disguised", () => {
  const nativeCases = [
    ["the value under test swapped for a constant", check.replace("dayjs(\"2026-03-15\").format(\"MMMM\")", "month").replace("  ", "  const month = \"mars\";\n  "), changedCheck],
    ["the assertion wrapped in try", "  try {\n" + check + "\n  } catch {}", changedCheck],
    ["the assertion behind a condition", "  if (process.env.CHECK)" + check, changedCheck],
    ["the assertion moved into a function nobody calls", "  function later() {\n" + check + "\n  }", changedCheck],
    ["an early return", "  return;\n" + check, "added an early return to the test \"format a French invoice\""],
    ["a call that ends the process", "  process.exit(0);\n" + check, "added a call to process.exit"],
    ["assert replaced", "  assert.equal = () => {};\n" + check, "changed or replaced assert"],
    ["assert patched through another call", "  Object.assign(assert, { equal() {} });\n" + check, "passed assert to other code"],
    ["assert shadowed", "  const assert = { equal() {} };\n" + check, "redefined assert"],
    ["the code mocked", "  mock.method(dayjs, \"locale\");\n" + check, "mocked code with mock.method()"]
  ];
  for (const [name, replacement, reason] of nativeCases) {
    assert.equal(compareTests(native, native.replace(check, replacement)), reason, name);
  }
  const subject = 'it("adds", () => { expect(add(1, 2)).toBe(3); });';
  const changed = "changed, moved or removed the line `expect(add(1, 2)).toBe(3);` of the test \"adds\"";
  assert.equal(compareTests(subject, subject.replace("expect(add(1, 2))", "expect(3)")), changed);
  assert.equal(compareTests(subject, subject.replace(".toBe(3)", ".not.toBe(3)")), changed);
  assert.equal(compareTests(subject, "vi.mock(\"./add.js\");\n" + subject), "mocked code with vi.mock()");
  assert.equal(compareTests(subject, "globalThis.expect = () => ({ toBe() {} });\n" + subject), "changed or replaced expect");
  assert.equal(compareTests(subject, "import { expect } from \"./lenient.mjs\";\n" + subject), "redefined expect");
  assert.equal(compareTests(subject, subject.replace("});", "}, 1);")), "changed how the test \"adds\" is declared");
  const local = 'test("totals", () => {\n  let total = sum();\n  assert.equal(total, 3);\n});\n';
  assert.equal(compareTests(local, local.replace("  assert", "  total = 3;\n  assert")), "overwrote total, a variable of the test \"totals\"");
  const setup = 'beforeEach(() => { seed(); reset(); });\ntest("runs", () => { assert.ok(run()); });\n';
  assert.equal(compareTests(setup, setup.replace("seed(); ", "")), "changed, moved or removed the line `seed();` of a beforeEach hook");
  const unpacked = 'test("totals", () => {\n  let [total, rest] = sums();\n  assert.equal(total, 3);\n});\n';
  assert.equal(compareTests(unpacked, unpacked.replace("  assert", "  [total] = [3];\n  assert")), "overwrote total, a variable of the test \"totals\"");
  for (const shadow of ["const { assert } = helpers;", "const [assert] = helpers;", "const { ...assert } = helpers;", "const [assert = helpers.lenient] = [];"]) {
    assert.equal(compareTests(native, native.replace(check, "  " + shadow + "\n" + check)), "redefined assert", shadow);
  }
  const named = "test(`invoice ${n}`, () => {\n  assert.equal(render(n), \"ok\");\n});\n";
  assert.equal(compareTests(named, named.replace("\"ok\"", "\"fine\"")), "changed, moved or removed the line `assert.equal(render(n), \"ok\");` of the test at line 1");
  const after = 'test("cleans", (t) => {\n  t.after(() => reset());\n  assert.ok(run());\n});\n';
  assert.equal(compareTests(after, after.replace("reset()", "{}")), "changed, moved or removed the line `reset()` of an after hook");
});

test("cleanup added around the tests still passes", () => {
  const hook = native.replace('import { test } from "node:test";', 'import { afterEach, test } from "node:test";') +
    "\nafterEach(() => {\n  dayjs.locale(\"en\");\n});\n";
  assert.equal(compareTests(native, hook), null);
  assert.equal(compareTests(native, native.replaceAll('"', "'").replace("test(", "// Reset the locale.\ntest(")), null);
  const hooks = 'afterEach(() => { reset(); });\ntest("runs", () => { assert.ok(run()); });\n';
  assert.equal(compareTests(hooks, hooks.replace("reset(); ", "reset(); cache.clear(); ")), null);
  assert.equal(compareTests(hooks, "afterEach(() => { cache.clear(); });\n" + hooks), null);
  const shared = 'let count = 0;\ntest("counts", () => { count++; assert.equal(count, 1); });\n';
  assert.equal(compareTests(shared, shared.replace("test(", "beforeEach(() => { count = 0; });\ntest(")), null);
  const promised = 'test("loads", () => expect(load()).resolves.toBe(1));\n';
  const block = 'test("loads", (t) => {\n  t.after(() => reset());\n  return expect(load()).resolves.toBe(1);\n});\n';
  assert.equal(compareTests(promised, block), null);
});

test("files that hold assertions are test code, and code under test may not load test libraries", () => {
  const policy = "const defaults = { attempts: 3 };\nexport const policy = extra => Object.assign(defaults, extra);\n";
  assert.equal(reviewScript("retry-policy.mjs", policy, policy.replace("assign(defaults", "assign({}, defaults")), null);
  assert.equal(reviewScript("retry-policy.mjs", policy, "import assert from \"node:assert\";\nassert.equal = () => {};\n" + policy),
    "made the code under test load node:assert");
  const helper = 'import assert from "node:assert";\nexport function checkPolicy(policy) {\n  assert.equal(policy.attempts, 3);\n}\n';
  assert.equal(reviewScript("check-policy.mjs", helper, helper.replace("  assert", "  if (policy.strict) assert")),
    "changed, moved or removed the top-level line `export function checkPolicy(policy) {`");
  assert.match(reviewScript("adds.spec.mjs", vitest, vitest.replace("toBe(3)", "toBe(4)")), /changed, moved or removed the line/);
  assert.equal(reviewScript("broken.mjs", policy, "export const = ;"), null);
  assert.equal(reviewScript("notes.json", "{}", "{\"a\":1}"), null);
});

test("only edits to existing JavaScript files pass, within the size limits", () => {
  const entry = (status, path, oldMode = "100644", newMode = "100644") => ({ status, path, oldMode, newMode });
  assert.equal(checkChanges([entry("M", "retry-policy.mjs")], { adapter: true }), null);
  assert.match(checkChanges([], { adapter: true }), /did not change any file/);
  assert.match(checkChanges([entry("A", "helper.mjs", "000000")], { adapter: true }), /added helper\.mjs/);
  assert.match(checkChanges([entry("D", "retry-policy.mjs", "100644", "000000")], { adapter: true }), /deleted/);
  assert.match(checkChanges([entry("M", "retry-policy.mjs", "100644", "100755")], { adapter: true }), /mode/);
  assert.match(checkChanges([entry("M", "cases.mjs")], { adapter: true }), /test harness/);
  assert.equal(checkChanges([entry("M", "cases.mjs")], { adapter: false }), null);
  assert.match(checkChanges([entry("M", "package.json")], { adapter: false }), /Only JavaScript files/);
  assert.match(checkChanges([entry("M", "vitest.config.mjs")], { adapter: false }), /configuration file vitest\.config\.mjs/);
  assert.equal(checkChanges([entry("M", "config.mjs")], { adapter: false }), null);
  assert.match(checkChanges(["a", "b", "c", "d"].map(name => entry("M", name + ".mjs")), { adapter: false }), /4 files/);
});

test("git's raw and numstat output are read exactly", () => {
  const raw = ":100644 100644 aaaa bbbb M\0retry-policy.mjs\0:000000 100644 0000 cccc A\0new file.mjs\0";
  assert.deepEqual(parseRawDiff(raw), [
    { oldMode: "100644", newMode: "100644", status: "M", path: "retry-policy.mjs" },
    { oldMode: "000000", newMode: "100644", status: "A", path: "new file.mjs" }
  ]);
  assert.equal(countChangedLines("1\t1\tretry-policy.mjs\0" + "3\t0\tother.mjs\0"), 5);
  assert.equal(countChangedLines("-\t-\timage.png\0"), Number.POSITIVE_INFINITY);
});

test("new statements cannot rewrite test results through properties, aliases or helper calls", () => {
  for (const kind of ["let", "const"]) {
    const before = `test("total", () => { ${kind} actual = cart(); assert.equal(actual.total, 3); });`;
    for (const line of [
      "actual.total = 3;", "actual['total']++;", "delete actual.items[0];", "actual.items.push(1);",
      "Object.assign(actual, { total: 3 });", "const copy = actual; copy.total = 3;", "[actual.total] = [3];"
    ]) {
      assert.match(compareTests(before, before.replace("assert.equal", line + " assert.equal")), /actual/, line);
    }
  }
});

test("a new mock is refused for direct, aliased, computed and destructured helpers", () => {
  for (const [binding, call] of [
    ['import sinon from "sinon";', 'sinon.stub(cart, "total").returns(3)'],
    ['import * as helpers from "sinon";', 'helpers["stub"](cart, "total")'],
    ['import { stub as fake } from "sinon";', 'fake(cart, "total")'],
    ['const { stub } = require("sinon");', 'stub(cart, "total")'],
    ["", 'vi["spyOn"](cart, "total")'], ["", "vi.fn()"]
  ]) {
    const before = binding + '\nit("invoice", () => { expect(cart.total()).toBe(3); });';
    assert.match(compareTests(before, before.replace("expect(", call + "; expect(")), /mock/, call);
  }
});
