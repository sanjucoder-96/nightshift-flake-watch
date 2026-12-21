import { parse } from "acorn";
import { simple } from "acorn-walk";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { arrayRule } from "./array-rule.mjs";

const parseModule = source => parse(source, { sourceType: "module", ecmaVersion: "latest", locations: true });

function assignRule(node) {
  const call = node.argument;
  if (call?.type !== "CallExpression" || call.optional || call.arguments.length !== 2) return null;
  const { callee } = call;
  if (callee.type !== "MemberExpression" || callee.computed || callee.optional ||
      callee.object.name !== "Object" || callee.property.name !== "assign") return null;
  const [base, overrides] = call.arguments;
  if (base.type !== "Identifier" || overrides.type !== "Identifier") return null;
  return {
    kind: "assign", receiver: base.name,
    expected: "return Object.assign({}, " + base.name + ", " + overrides.name + ");",
    reason: "Object.assign writes into " + base.name + ". Copy the defaults before applying overrides."
  };
}

function sharedLiterals(tree) {
  const literals = new Map();
  for (const statement of tree.body) {
    const declaration = statement.declaration ?? statement;
    if (declaration.kind !== "const") continue;
    for (const { id, init } of declaration.declarations) {
      if (id.type === "Identifier" && init) literals.set(id.name, init);
    }
  }
  return literals;
}

function supportedReturn(fn, literals) {
  if (fn.type !== "FunctionDeclaration" || fn.body.body.length !== 1) return null;
  const [node] = fn.body.body;
  if (node.type !== "ReturnStatement" || node.loc.start.line !== node.loc.end.line) return null;
  const rule = assignRule(node) ?? arrayRule(node);
  if (!rule || !literals.has(rule.receiver)) return null;
  const literal = literals.get(rule.receiver);
  if (rule.kind === "assign" ? literal.type !== "ObjectExpression" :
      literal.type !== "ArrayExpression" || literal.elements.includes(null)) return null;
  const parameters = fn.params.map(param => param.left ?? param);
  if (parameters.some(param => param.type !== "Identifier" || param.name === rule.receiver || param.name === "Object")) return null;
  return { ...rule, index: node.loc.start.line - 1, sourceRange: [node.start, node.end] };
}

export function inspectModule(source, filename) {
  if (!source.endsWith("\n")) return [];
  const tree = parseModule(source);
  const lines = source.slice(0, -1).split("\n");
  const literals = sharedLiterals(tree);
  const targets = [];
  for (const statement of tree.body) {
    const rule = supportedReturn(statement.declaration ?? statement, literals);
    if (!rule) continue;
    const line = lines[rule.index];
    if (line.trim() !== source.slice(...rule.sourceRange) || !line.endsWith(";")) continue;
    const indent = line.slice(0, line.length - line.trimStart().length);
    targets.push({ ...rule, filename, lines, indent });
  }
  return targets;
}

export function findTarget(directory) {
  const files = readdirSync(directory, { withFileTypes: true });
  if (!files.some(file => file.name === "test-cases.json") || files.some(file => !file.isFile())) return null;
  const targets = [];
  for (const { name } of files) {
    if (!name.endsWith(".mjs") || name === "cases.mjs") continue;
    if (!/^[\w.-]+$/.test(name)) return null;
    try {
      targets.push(...inspectModule(readFileSync(join(directory, name), "utf8"), name));
    } catch {
      return null;
    }
  }
  return targets.length === 1 ? targets[0] : null;
}

// These calls are investigation leads. Tests must establish whether the state actually leaks.
const libraryCalls = new Map([
  ["dayjs.locale", "Check the process-wide locale. Set the language on an instance or restore the previous locale in teardown."],
  ["slugify.extend", "Check the process-wide character map. Isolate the extension in another process or use a fresh module instance."]
]);

export function nativeLead(directory, witness) {
  if (!witness || !readdirSync(directory).includes(witness.predecessor)) return null;
  const filename = witness.predecessor;
  let tree;
  try {
    tree = parseModule(readFileSync(join(directory, filename), "utf8"));
  } catch {
    return null;
  }
  const imports = new Map();
  const leads = [];
  simple(tree, {
    ImportDeclaration(node) {
      const binding = node.specifiers.find(item => item.type === "ImportDefaultSpecifier");
      if (binding) imports.set(binding.local.name, node.source.value);
    },
    CallExpression(node) {
      const member = node.callee;
      if (member.type !== "MemberExpression" || member.computed || !node.arguments.length) return;
      const name = imports.get(member.object.name) + "." + member.property.name;
      const reason = libraryCalls.get(name);
      if (reason) leads.push({ filename, line: node.loc.start.line, kind: name, reason });
    }
  });
  return leads.length === 1 ? leads[0] : null;
}

export function describeTarget(fixture) {
  const target = findTarget(fixture);
  if (!target) return null;
  const { filename, index, lines, kind, receiver, reason } = target;
  return { filename, line: index + 1, statement: lines[index].trim(), kind, receiver, reason };
}
