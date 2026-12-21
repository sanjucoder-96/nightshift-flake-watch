// A scripted OpenAI-compatible model that drives the real Tirion CLI through its own tools:
// read the file, apply one patch, answer. It checks the plumbing between Flake Watch and Tirion
// on your machine. A run that uses it is a check, never evidence of Tirion fixing anything.
import { once } from "node:events";
import { createServer } from "node:http";

export const assignScript = [
  { tool: "read_slice", arguments: { path: "retry-policy.mjs" } },
  {
    tool: "apply_patch", arguments: { operations: [{
      kind: "search_replace", path: "retry-policy.mjs",
      search: "return Object.assign(defaultPolicy, overrides);", replace: "return Object.assign({}, defaultPolicy, overrides);"
    }] }
  },
  { text: "retry-policy.mjs now copies defaultPolicy into a fresh object before applying overrides." }
];

function chunk(meta, delta, reason = null, usage) {
  return "data: " + JSON.stringify({ ...meta, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: reason }], usage }) + "\n\n";
}

export async function startScriptedModel(script = assignScript) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let payload = "";
    for await (const part of request) payload += part;
    const body = payload ? JSON.parse(payload) : {};
    requests.push({ url: request.url, body });
    if (request.url.endsWith("/models")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ object: "list", data: [{ id: body.model ?? "qwen3-4b", object: "model" }] }));
      return;
    }
    if (!request.url.endsWith("/chat/completions")) {
      response.writeHead(404, { "content-type": "application/json" });
      response.end("{}");
      return;
    }
    const answered = (body.messages ?? []).filter(message => message.role === "tool").length;
    const step = script[Math.min(answered, script.length - 1)];
    const meta = { id: "scripted-" + requests.length, created: 1, model: body.model ?? "qwen3-4b" };
    const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };
    response.writeHead(200, { "content-type": "text/event-stream" });
    if (step.tool) {
      const call = { index: 0, id: "call_" + requests.length, type: "function", function: { name: step.tool, arguments: JSON.stringify(step.arguments) } };
      response.write(chunk(meta, { role: "assistant", tool_calls: [call] }));
      response.write(chunk(meta, {}, "tool_calls", usage));
    } else {
      response.write(chunk(meta, { role: "assistant", content: step.text }));
      response.write(chunk(meta, {}, "stop", usage));
    }
    response.end("data: [DONE]\n\n");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { url: "http://127.0.0.1:" + server.address().port + "/v1", requests, close: () => server.close() };
}
