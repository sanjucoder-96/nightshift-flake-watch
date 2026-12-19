// Return statements only. The caller independently checks the module binding.
export function arrayRule(node) {
  if (node.type !== "ReturnStatement") return null;
  const { argument } = node;
  if (argument?.type !== "CallExpression" || argument.optional) return null;
  const { callee, arguments: args } = argument;
  if (callee.type !== "MemberExpression" || callee.computed || callee.optional) return null;
  const { object, property } = callee;
  if (object.type !== "Identifier" || property.type !== "Identifier") return null;
  const receiver = object.name;
  const kind = property.name;
  if (kind !== "sort" && kind !== "reverse") return null;
  if (args.length && (kind !== "sort" || args.length !== 1 || args[0].type !== "Identifier")) return null;
  const method = kind === "sort" ? "toSorted" : "toReversed";
  return {
    kind, receiver,
    expected: "return " + receiver + "." + method + "(" + (args[0]?.name ?? "") + ");",
    reason: kind + "() reorders " + receiver + " in place. Use " + method + "() to preserve the original order."
  };
}
