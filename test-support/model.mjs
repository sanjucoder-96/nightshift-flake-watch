// Stand-in OpenAI-compatible model for the Omega agents in tests. Answers come from a list.
import { once } from "node:events";
import { createServer } from "node:http";

export async function startModel(answer) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let payload = "";
    for await (const chunk of request) payload += chunk;
    const body = JSON.parse(payload);
    requests.push(body);
    const content = typeof answer === "function" ? answer(body, requests.length) : answer;
    const metadata = { id: "test-reply", created: 1, model: body.model };
    if (body.stream) {
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const chunk = (delta, reason = null) => response.write("data: " + JSON.stringify({
        ...metadata, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: reason }]
      }) + "\n\n");
      chunk({ role: "assistant", content });
      chunk({}, "stop");
      response.end("data: [DONE]\n\n");
    } else {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({
        ...metadata, object: "chat.completion",
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }]
      }));
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return { url: "http://127.0.0.1:" + server.address().port + "/v1", requests, close: () => server.close() };
}
