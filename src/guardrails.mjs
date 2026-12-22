// Checks a Tirion edit before any test runs. The suite is the specification: an edit may change
// the code under test or add cleanup to a test, but never change, move or weaken what a test checks.
import { parse } from "acorn";
import { simple } from "acorn-walk";

export const editLimits = Object.freeze({ files: 3, changedLines: 40 });
const scriptFile = /\.[cm]?js$/;
const testFile = /\.(test|spec)\.[cm]?js$/;
const configFile = /\.(config|workspace)\.[cm]?js$|^\.[\w-]+rc\.[cm]?js$/;
const harnessFiles = new Set(["cases.mjs", "test-cases.json"]);
const testCalls = new Set(["test", "it", "describe", "suite"]);
const hookCalls = new Set(["before", "after", "beforeEach", "afterEach", "beforeAll", "afterAll"]);
const skipFlags = new Set(["skip", "todo", "only"]);
const fileModes = new Set(["100644", "100755"]);
const assertModules = new Set(["assert", "assert/strict", "node:assert", "node:assert/strict"]);
const expectModules = new Set(["vitest", "@jest/globals", "chai", "expect"]);
const testLibraries = new Set([...assertModules, ...expectModules, "node:test", "sinon", "testdouble", "esmock", "proxyquire"]);
const mockCalls = new Set(["stub", "spy", "fake", "replace", "fn", "mock", "doMock", "spyOn", "stubGlobal", "stubEnv", "module", "method", "property", "getter", "setter", "replaceProperty"]);
const mockRoots = new Set(["vi", "vitest", "jest", "mock", "sinon", "td"]);
const globalObjects = new Set(["globalThis", "global", "window", "self"]);
const exitCalls = new Set(["exit", "abort", "kill", "reallyExit"]);

// Read `git diff --cached --raw -z --no-renames` output: a header then one path per entry.
export function parseRawDiff(output) {
  const fields = output.split("\0");
  const entries = [];
  for (let index = 0; index + 1 < fields.length && fields[index].startsWith(":"); index += 2) {
    const [oldMode, newMode, , , status] = fields[index].slice(1).split(" ");
    entries.push({ oldMode, newMode, status, path: fields[index + 1] });
  }
  return entries;
}

// Read `git diff --cached --numstat -z`. Binary files report "-" and count as too large.
export function countChangedLines(output) {
  let total = 0;
  for (const record of output.split("\0")) {
    const [added, deleted] = record.split("\t");
    if (added === undefined || deleted === undefined) continue;
    if (added === "-" || deleted === "-") return Number.POSITIVE_INFINITY;
    total += Number(added) + Number(deleted);
  }
  return total;
}

const actions = { A: "added", D: "deleted", T: "changed the type of", R: "renamed", C: "copied" };

export function checkChanges(entries, { adapter }) {
  if (!entries.length) return "Tirion did not change any file.";
  if (entries.length > editLimits.files) {
    return "Tirion changed " + entries.length + " files. At most " + editLimits.files + " may change.";
  }
  for (const { status, oldMode, newMode, path } of entries) {
    if (status !== "M") return "Tirion " + (actions[status] ?? "changed") + " " + path + ". Only edits to existing files are accepted.";
    if (oldMode !== newMode || !fileModes.has(newMode)) return "Tirion changed the mode of " + path + ".";
    const name = path.split("/").at(-1);
    if (adapter && harnessFiles.has(name)) return "Tirion edited the test harness " + path + ". The fix belongs in the code under test.";
    if (!scriptFile.test(name)) return "Tirion edited " + path + ". Only JavaScript files may change.";
    if (configFile.test(name)) return "Tirion edited the configuration file " + path + ". Fix the code under test or add cleanup to a test.";
  }
  return null;
}

export const isTestFile = path => testFile.test(path);

function parseScript(source) {
  try {
    return parse(source, { sourceType: "module", ecmaVersion: "latest", allowHashBang: true });
  } catch {
    return parse(source, { sourceType: "script", ecmaVersion: "latest", allowHashBang: true, allowReturnOutsideFunction: true });
  }
}

function parseOrNull(source) {
  try {
    return parseScript(source);
  } catch {
    return null;
  }
}

// Structure without positions or quoting, so reformatting a line is not a change but editing it is.
const ignoredKeys = new Set(["start", "end", "loc", "range", "raw"]);
const shapes = new WeakMap();
function shape(node) {
  if (!node || typeof node !== "object") return JSON.stringify(node);
  if (!shapes.has(node)) {
    shapes.set(node, JSON.stringify(node, (key, value) => {
      if (ignoredKeys.has(key)) return undefined;
      return typeof value === "bigint" ? value + "n" : value;
    }));
  }
  return shapes.get(node);
}

const isFunction = node => node?.type === "ArrowFunctionExpression" || node?.type === "FunctionExpression" ||
  node?.type === "FunctionDeclaration";

// Visit a node and everything inside it. `nested` is true inside a function defined in it.
function visit(node, callback, nested = false) {
  callback(node, nested);
  const deeper = nested || isFunction(node);
  for (const [key, value] of Object.entries(node)) {
    if (ignoredKeys.has(key) || !value || typeof value !== "object") continue;
    // In obj.name and { name: value }, name is a property key, not a variable reference.
    if (!node.computed && (key === "property" || key === "key")) continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (typeof child?.type === "string") visit(child, callback, deeper);
    }
  }
}

function rootName(node) {
  let current = node;
  while (current?.type === "MemberExpression" || current?.type === "CallExpression" || current?.type === "ChainExpression") {
    current = current.type === "CallExpression" ? current.callee : current.object ?? current.expression;
  }
  return current?.type === "Identifier" ? current.name : undefined;
}

function boundNames(pattern, names = []) {
  if (!pattern) return names;
  if (pattern.type === "Identifier") names.push(pattern.name);
  else if (pattern.type === "ObjectPattern") pattern.properties.forEach(item => boundNames(item.value ?? item.argument, names));
  else if (pattern.type === "ArrayPattern") pattern.elements.forEach(item => boundNames(item, names));
  else if (pattern.type === "RestElement") boundNames(pattern.argument, names);
  else if (pattern.type === "AssignmentPattern") boundNames(pattern.left, names);
  return names;
}

function requiredModule(init) {
  return init?.type === "CallExpression" && init.callee.type === "Identifier" && init.callee.name === "require" &&
    init.arguments[0]?.type === "Literal" ? init.arguments[0].value : undefined;
}

function importedAssertions(source, specifier) {
  if (assertModules.has(source)) return true;
  if (!expectModules.has(source)) return false;
  const imported = specifier.imported?.name ?? specifier.imported?.value;
  return specifier.type !== "ImportSpecifier" || ["expect", "assert", "should"].includes(imported);
}

function assertionBindings(statement) {
  if (statement.type === "ImportDeclaration") {
    return statement.specifiers.filter(specifier => importedAssertions(statement.source.value, specifier)).map(specifier => specifier.local.name);
  }
  if (statement.type !== "VariableDeclaration") return [];
  return statement.declarations.filter(({ init }) => assertModules.has(requiredModule(init)) || expectModules.has(requiredModule(init)))
    .flatMap(({ id }) => boundNames(id));
}

// The names assertions are made with: assert and expect, plus whatever the file imports them as.
function assertionNames(program) {
  return new Set(["assert", "expect", ...program.body.flatMap(assertionBindings)]);
}

function calleeParts(callee) {
  if (callee.type === "Identifier") return { name: callee.name };
  if (callee.type === "MemberExpression" && !callee.computed && callee.object.type === "Identifier") {
    return { name: callee.object.name, flag: callee.property.name };
  }
  return {};
}

function isSkipOption(property) {
  if (property.type !== "Property") return false;
  const key = property.key.name ?? property.key.value;
  return skipFlags.has(key) && !(property.value.type === "Literal" && property.value.value === false);
}

function recordTest(shapeOf, node, flag) {
  if (skipFlags.has(flag)) shapeOf.skips++;
  const [title, options] = node.arguments;
  if (title?.type === "Literal" && typeof title.value === "string") shapeOf.titles.push(title.value);
  if (options?.type === "ObjectExpression" && options.properties.some(isSkipOption)) shapeOf.skips++;
}

// Test titles in order, and how many skip, todo and only markers the file has.
export function testShape(source) {
  const tree = typeof source === "string" ? parseScript(source) : source;
  const result = { titles: [], skips: 0 };
  simple(tree, {
    CallExpression(node) {
      const { name, flag } = calleeParts(node.callee);
      if (testCalls.has(name)) recordTest(result, node, flag);
      else if (skipFlags.has(flag) && name !== "assert") result.skips++;
    }
  });
  return result;
}

// A statement that declares a test, a group or a hook: test(...), it.only(...), t.after(...), await t.test(...).
function testCall(statement) {
  if (statement.type !== "ExpressionStatement") return null;
  const call = statement.expression.type === "AwaitExpression" ? statement.expression.argument : statement.expression;
  if (call.type !== "CallExpression") return null;
  const { name, flag } = calleeParts(call.callee);
  const own = testCalls.has(name) || hookCalls.has(name) ? name : flag;
  const kind = (testCalls.has(own) && "test") || (hookCalls.has(own) && "hook");
  if (!kind) return null;
  const fnIndex = call.arguments.findIndex(isFunction);
  const title = kind === "test" ? call.arguments[0] : undefined;
  return { kind, own, call, fnIndex, fn: call.arguments[fnIndex], title, start: statement.start };
}

function labelOf(info, source) {
  if (info.kind === "hook") return (/^[aeiou]/.test(info.own) ? "an " : "a ") + info.own + " hook";
  const what = info.own === "describe" || info.own === "suite" ? "the group " : "the test ";
  if (info.title?.type === "Literal") return what + JSON.stringify(info.title.value);
  return what + "at line " + source.slice(0, info.start).split("\n").length;
}

function snippet(node, source) {
  const text = source.slice(node.start, node.end).split("\n")[0].trim().replaceAll("`", "'");
  return text.length > 90 ? text.slice(0, 89) + "…" : text;
}

function bodyStatements(fn) {
  return fn.body.type === "BlockStatement" ? fn.body.body : [{ type: "ReturnStatement", argument: fn.body, start: fn.body.start, end: fn.body.end }];
}

// A test may gain one parameter, its context t, to register cleanup. Nothing else about it may change.
function declarationChanged(was, now, names) {
  const before = was.call.arguments;
  const after = now.call.arguments;
  if (shape(was.call.callee) !== shape(now.call.callee) || before.length !== after.length || was.fnIndex !== now.fnIndex) return true;
  if (before.some((argument, index) => index !== was.fnIndex && shape(argument) !== shape(after[index]))) return true;
  if (!was.fn) return false;
  if (was.fn.type !== now.fn.type || was.fn.async !== now.fn.async || was.fn.generator !== now.fn.generator) return true;
  const [context] = now.fn.params;
  const addedContext = !was.fn.params.length && now.fn.params.length === 1 && context.type === "Identifier" && !names.has(context.name);
  return !addedContext && shape(was.fn.params) !== shape(now.fn.params);
}

// Variables a test declares for itself. Added code may not overwrite them.
function testLocals(info) {
  if (info.own === "describe" || info.own === "suite" || !info.fn) return new Set();
  const names = new Set();
  for (const statement of bodyStatements(info.fn)) {
    if (statement.type === "VariableDeclaration") {
      statement.declarations.forEach(item => boundNames(item.id).forEach(name => names.add(name)));
    }
  }
  return names;
}

function sameImport(was, now, scope) {
  if (now.type !== "ImportDeclaration" || was.source.value !== now.source.value) return false;
  const kept = new Set(now.specifiers.map(shape));
  if (!was.specifiers.every(item => kept.has(shape(item)))) return false;
  const before = new Set(was.specifiers.map(shape));
  return now.specifiers.every(item => before.has(shape(item)) || !scope.names.has(item.local.name));
}

function sameStatement(was, now, scope) {
  return was.type === "ImportDeclaration" ? sameImport(was, now, scope) : shape(was) === shape(now);
}

function sameTarget(was, now) {
  if (!now || now.kind !== was.kind) return false;
  return was.kind === "test" ? shape(was.title) === shape(now.title) : shape(was.call.callee) === shape(now.call.callee);
}

// Find where an original test or hook went, and check what happened inside it.
function matchTestCall(was, statements, from, scope) {
  const label = labelOf(was, scope.before);
  let reason = null;
  for (let index = from; index < statements.length; index++) {
    const now = testCall(statements[index]);
    if (!sameTarget(was, now)) continue;
    const problem = declarationChanged(was, now, scope.names) ? "changed how " + label + " is declared"
      : was.fn && compareBlock(bodyStatements(was.fn), bodyStatements(now.fn), { ...scope, label, locals: new Set([...scope.locals, ...testLocals(was)]) });
    if (!problem) return { index };
    reason ??= problem;
  }
  return { reason };
}

function findStatement(statement, statements, from, scope) {
  const was = testCall(statement);
  if (was) return matchTestCall(was, statements, from, scope);
  const index = statements.findIndex((item, position) => position >= from && sameStatement(statement, item, scope));
  return index < 0 ? {} : { index };
}

// Every original statement must still be there, unchanged and in order. New ones may only be added.
function compareBlock(was, now, scope) {
  let cursor = 0;
  for (const statement of was) {
    const { index, reason } = findStatement(statement, now, cursor, scope);
    if (reason) return reason;
    if (index === undefined) {
      const line = "`" + snippet(statement, scope.before) + "`";
      return "changed, moved or removed " + (scope.label ? "the line " + line + " of " + scope.label : "the top-level line " + line);
    }
    const problem = addedProblem(now.slice(cursor, index), scope);
    if (problem) return problem;
    cursor = index + 1;
  }
  return addedProblem(now.slice(cursor), scope);
}

function memberName(node) {
  return node.computed ? node.property.value : node.property.name;
}

function touchesAssertions(target, names) {
  const root = rootName(target);
  if (names.has(root)) return root;
  if (target?.type === "MemberExpression" && globalObjects.has(root) && names.has(memberName(target))) return memberName(target);
  return undefined;
}

function declarationNames(node) {
  switch (node.type) {
    case "VariableDeclarator": return boundNames(node.id);
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression": return [...(node.id ? [node.id.name] : []), ...node.params.flatMap(item => boundNames(item))];
    case "ClassDeclaration": return node.id ? [node.id.name] : [];
    case "CatchClause": return boundNames(node.param);
    case "ImportSpecifier":
    case "ImportDefaultSpecifier":
    case "ImportNamespaceSpecifier": return [node.local.name];
    default: return [];
  }
}

// Treat imported Sinon bindings as mock helpers even when aliased or destructured.
function sinonBindings(program) {
  const names = new Set(["sinon"]);
  visit(program, node => {
    if (node.type === "ImportDeclaration" && node.source.value === "sinon") {
      for (const item of node.specifiers) names.add(item.local.name);
    }
    if (node.type === "VariableDeclarator" && requiredModule(node.init) === "sinon") {
      for (const name of boundNames(node.id)) names.add(name);
    }
  });
  return names;
}

function isMockCall(callee, mocks) {
  if (mocks.has(rootName(callee))) return true;
  if (callee.type !== "MemberExpression" || !mockCalls.has(memberName(callee))) return false;
  const owner = callee.object;
  return mockRoots.has(rootName(owner)) || (owner.type === "MemberExpression" && memberName(owner) === "mock");
}

function callProblem(node, scope) {
  const { callee } = node;
  if (callee.type === "MemberExpression" && rootName(callee) === "process" && exitCalls.has(memberName(callee))) {
    return "added a call to process." + memberName(callee);
  }
  if (requiredModule(node) === "sinon" || isMockCall(callee, scope.mocks)) return "mocked code with " + snippet(callee, scope.after) + "()";
  const passed = node.arguments.find(item => item.type === "Identifier" && scope.names.has(item.name));
  return passed ? "passed " + passed.name + " to other code" : null;
}

// What an assignment, increment or delete writes to.
function writeTarget(node) {
  if (node.type === "AssignmentExpression") return node.left;
  if (node.type === "UpdateExpression") return node.argument;
  return node.type === "UnaryExpression" && node.operator === "delete" ? node.argument : null;
}

function writeProblem(target, { names, locals, label }) {
  const library = touchesAssertions(target, names);
  if (library) return "changed or replaced " + library;
  const local = [rootName(target), ...boundNames(target)].find(name => locals.has(name));
  return local ? "overwrote " + local + ", a variable of " + label : null;
}

function nodeProblem(node, nested, scope) {
  if (!nested && (node.type === "ReturnStatement" || node.type === "ThrowStatement")) {
    const exit = node.type === "ReturnStatement" ? "return" : "throw";
    return "added an early " + exit + (scope.label ? " to " + scope.label : " at the top level");
  }
  if (node.type === "CallExpression") return callProblem(node, scope);
  const target = writeTarget(node);
  if (target) return writeProblem(target, scope);
  // Reject new aliases and indirect mutations too, including Object.assign(result, ...).
  if (node.type === "Identifier" && scope.locals.has(node.name)) {
    return "used " + node.name + ", a protected variable of " + scope.label;
  }
  if (node.type === "Identifier" && scope.mocks.has(node.name)) {
    return "referenced a mock helper " + node.name;
  }
  const redefined = declarationNames(node).find(name => scope.names.has(name));
  return redefined ? "redefined " + redefined : null;
}

function addedProblem(statements, scope) {
  for (const statement of statements) {
    let problem = null;
    visit(statement, (node, nested) => {
      problem ??= nodeProblem(node, nested, scope);
    });
    if (problem) return problem;
  }
  return null;
}

// Compare a test file before and after Tirion's edit. Returns why the edit weakens a test, or null.
export function compareTests(before, after) {
  const was = parseOrNull(before);
  const now = parseOrNull(after);
  if (!was || !now) return "left a test file that does not parse";
  const [shapeBefore, shapeAfter] = [testShape(was), testShape(now)];
  if (JSON.stringify(shapeBefore.titles) !== JSON.stringify(shapeAfter.titles)) return "renamed, removed or reordered a test";
  if (shapeAfter.skips > shapeBefore.skips) return "skipped or focused a test";
  return compareBlock(was.body, now.body, { names: assertionNames(was), mocks: sinonBindings(now), locals: new Set(), label: "", before, after });
}

function loadedModules(program) {
  const sources = new Set();
  visit(program, node => {
    if (node.type === "ImportDeclaration" || node.type === "ImportExpression") sources.add(node.source.value);
    else if (node.type === "CallExpression") sources.add(requiredModule(node));
  });
  return sources;
}

// Code under test may change freely, but it may not start loading a test, assertion or mocking library.
export function compareSource(before, after) {
  const was = parseOrNull(before);
  const now = parseOrNull(after);
  if (!was || !now) return null;
  const loaded = loadedModules(was);
  const added = [...loadedModules(now)].find(source => testLibraries.has(source) && !loaded.has(source));
  return added ? "made the code under test load " + added : null;
}

// A file declares tests at its top level, or makes assertions anywhere, as a shared helper would.
function holdsTests(source) {
  const tree = parseOrNull(source);
  if (!tree) return false;
  if (tree.body.some(statement => testCall(statement)?.kind === "test")) return true;
  const names = assertionNames(tree);
  let found = false;
  simple(tree, {
    CallExpression(node) {
      found ||= names.has(rootName(node.callee));
    }
  });
  return found;
}

// Judge one edited script. Anything holding tests or assertions is held to the test rules.
export function reviewScript(path, before, after) {
  if (!scriptFile.test(path)) return null;
  return isTestFile(path) || holdsTests(before) ? compareTests(before, after) : compareSource(before, after);
}
