// Stand-in for the GitHub REST API and SonarQube Cloud's web API in tests. It keeps a tiny
// in-memory Git history so branches, commits, file reads and merges behave consistently.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 40);

// analyses lists which SonarQube analyses report on a commit: "pullRequest", "branch" or both.
// onCheck(sha, calls) runs when check runs are read, and beforeRequest(method, path, body) before any call.
// fullName is how GitHub spells the repository in pull requests: by default as configured.
export async function startGitHub({
  repository, project, files, verdicts = ["success"], findings = {}, token = "test-token",
  analyses = ["pullRequest"], onCheck, beforeRequest, fullName = repository
}) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const refs = new Map();
  const pulls = [];
  const requests = [];
  const checkCalls = new Map();
  let fixHeads = 0;
  const verdictBySha = new Map();

  function makeTree(entries) {
    const sha = hash(entries);
    trees.set(sha, entries);
    return sha;
  }
  function makeCommit(tree, parents, message) {
    const sha = hash([tree, parents, message, commits.size]);
    commits.set(sha, { sha, tree: { sha: tree }, parents: parents.map(item => ({ sha: item })), message });
    return sha;
  }
  const rootEntries = {};
  for (const [path, content] of Object.entries(files)) {
    const sha = hash(content);
    blobs.set(sha, content);
    rootEntries[path] = sha;
  }
  refs.set("main", makeCommit(makeTree(rootEntries), [], "Initial"));

  function ancestors(sha, seen = new Set()) {
    if (!sha || seen.has(sha)) return seen;
    seen.add(sha);
    for (const parent of commits.get(sha)?.parents ?? []) ancestors(parent.sha, seen);
    return seen;
  }

  const server = createServer(async (request, response) => {
    let payload = "";
    for await (const chunk of request) payload += chunk;
    const body = payload ? JSON.parse(payload) : undefined;
    const url = new URL(request.url, "http://127.0.0.1");
    requests.push({ method: request.method, path: url.pathname, query: url.search, body, authorization: request.headers.authorization });
    await beforeRequest?.(request.method, url.pathname, body);
    const send = (status, data) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(data === undefined ? "" : JSON.stringify(data));
    };
    if (url.pathname.startsWith("/api/")) return sonar(url, send);
    if (request.headers.authorization !== "Bearer " + token) return send(401, { message: "Bad credentials" });
    const prefix = "/repos/" + repository;
    if (!url.pathname.startsWith(prefix)) return send(404, { message: "Not Found" });
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    return route(request.method, path, url, body, send);
  });

  function sonar(url, send) {
    if (url.searchParams.get("projectKey") !== project && url.searchParams.get("componentKeys") !== project) {
      return send(404, { errors: [{ msg: "Project not found" }] });
    }
    if (url.pathname === "/api/qualitygates/project_status") return send(200, { projectStatus: { status: "ERROR", conditions: findings.conditions ?? [] } });
    if (url.pathname === "/api/issues/search") return send(200, { issues: findings.issues ?? [] });
    if (url.pathname === "/api/hotspots/search") return send(200, { hotspots: findings.hotspots ?? [] });
    return send(404, {});
  }

  function analysisQuery(kind, sha) {
    if (kind === "pullRequest") return "&pullRequest=" + pulls.find(item => ancestors(refs.get(item.head.ref)).has(sha))?.number;
    const branch = [...refs.keys()].find(name => name !== "main" && ancestors(refs.get(name)).has(sha));
    return "&branch=" + encodeURIComponent(branch ?? "main");
  }

  function checkRun(sha) {
    if (!verdictBySha.has(sha)) return [];
    const calls = (checkCalls.get(sha) ?? 0) + 1;
    checkCalls.set(sha, calls);
    onCheck?.(sha, calls);
    const verdict = verdictBySha.get(sha);
    const completed = verdict !== "pending" && calls > 1;
    return analyses.map((kind, index) => ({
      id: 1000 + calls * 10 + index, name: "SonarCloud Code Analysis", head_sha: sha, app: { id: 12526, slug: "sonarqubecloud" },
      status: completed ? "completed" : "in_progress", conclusion: completed ? verdict : null,
      details_url: server.origin + "/dashboard?id=" + project + analysisQuery(kind, sha),
      output: { title: verdict === "success" ? "Quality Gate passed" : "Quality Gate failed" }
    }));
  }

  function readFile(match, url, body, send) {
    const commit = commits.get(refs.get(url.searchParams.get("ref")) ?? url.searchParams.get("ref"));
    const blob = commit && trees.get(commit.tree.sha)[match[1]];
    return blob ? send(200, { type: "file", content: Buffer.from(blobs.get(blob)).toString("base64") }) : send(404, { message: "Not Found" });
  }

  function createBlob(match, url, body, send) {
    const sha = hash(body.content);
    blobs.set(sha, body.content);
    return send(201, { sha });
  }

  function createTree(match, url, body, send) {
    const entries = { ...trees.get(body.base_tree) };
    for (const item of body.tree) entries[item.path] = item.sha;
    return send(201, { sha: makeTree(entries) });
  }

  function createCommit(match, url, body, send) {
    const sha = makeCommit(body.tree, body.parents, body.message);
    verdictBySha.set(sha, verdicts[Math.min(fixHeads++, verdicts.length - 1)]);
    return send(201, { sha });
  }

  function createRef(match, url, body, send) {
    const name = body.ref.replace("refs/heads/", "");
    if (refs.has(name)) return send(422, { message: "Reference already exists" });
    refs.set(name, body.sha);
    return send(201, { ref: body.ref, object: { sha: body.sha } });
  }

  function moveRef(match, url, body, send) {
    if (!ancestors(body.sha).has(refs.get(match[1]))) return send(422, { message: "Update is not a fast forward" });
    refs.set(match[1], body.sha);
    return send(200, { object: { sha: body.sha } });
  }

  function openPull(match, url, body, send) {
    if (body.base === "main" && !refs.has(body.head)) return send(422, { message: "head missing" });
    const number = pulls.length + 1;
    const pull = {
      number, state: "open", merged_at: null, html_url: server.origin + "/pull/" + number,
      head: { ref: body.head, repo: { full_name: fullName } }, base: { ref: body.base }, title: body.title, body: body.body
    };
    pulls.push(pull);
    return send(201, pull);
  }

  function readPull(match, url, body, send) {
    const pull = pulls.find(item => item.number === Number(match[1]));
    if (!pull) return send(404, { message: "Not Found" });
    return send(200, { ...pull, head: { ...pull.head, sha: refs.get(pull.head.ref) } });
  }

  // The paths a commit changes since its merge base with another, as GitHub's three-dot compare reports.
  function compare(match, url, body, send) {
    const [from, to] = match[1].split("...");
    const base = refs.get(from) ?? from;
    const head = refs.get(to) ?? to;
    if (!commits.has(base) || !commits.has(head)) return send(404, { message: "Not Found" });
    const shared = ancestors(base);
    const queue = [head];
    let mergeBase = ancestors(head).has(base) ? base : undefined;
    while (queue.length && !mergeBase) {
      const sha = queue.shift();
      if (shared.has(sha)) mergeBase = sha;
      else queue.push(...commits.get(sha).parents.map(parent => parent.sha));
    }
    const before = trees.get(commits.get(mergeBase).tree.sha);
    const after = trees.get(commits.get(head).tree.sha);
    const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
    return send(200, { merge_base_commit: { sha: mergeBase }, files: [...paths].filter(path => before[path] !== after[path]).map(filename => ({ filename })) });
  }

  function merge(match, url, body, send) {
    if (body.base === "main") return send(403, { message: "Flake Watch must never merge into main" });
    const base = refs.get(body.base);
    const tip = refs.get(body.head) ?? (commits.has(body.head) ? body.head : undefined);
    if (!base || !tip) return send(404, { message: "Missing branch" });
    if (ancestors(base).has(tip)) return send(204);
    refs.set(body.base, makeCommit(commits.get(tip).tree.sha, [base, tip], body.commit_message));
    return send(201, { sha: refs.get(body.base), parents: [{ sha: base }, { sha: tip }] });
  }

  const routes = [
    ["GET", /^\/git\/ref\/heads\/(.+)$/, (match, url, body, send) =>
      refs.has(match[1]) ? send(200, { object: { sha: refs.get(match[1]) } }) : send(404, { message: "Not Found" })],
    ["GET", /^\/contents\/(.+)$/, readFile],
    ["GET", /^\/git\/commits\/(\w+)$/, (match, url, body, send) =>
      commits.has(match[1]) ? send(200, commits.get(match[1])) : send(404, {})],
    ["POST", /^\/git\/blobs$/, createBlob],
    ["POST", /^\/git\/trees$/, createTree],
    ["POST", /^\/git\/commits$/, createCommit],
    ["POST", /^\/git\/refs$/, createRef],
    ["PATCH", /^\/git\/refs\/heads\/(.+)$/, moveRef],
    ["GET", /^\/pulls$/, (match, url, body, send) => send(200, pulls.filter(item =>
      repository.split("/")[0] + ":" + item.head.ref === url.searchParams.get("head")))],
    ["POST", /^\/pulls$/, openPull],
    ["GET", /^\/pulls\/(\d+)$/, readPull],
    ["GET", /^\/compare\/(.+)$/, compare],
    ["GET", /^\/commits\/(\w+)\/check-runs$/, (match, url, body, send) => send(200, { check_runs: checkRun(match[1]) })],
    ["POST", /^\/merges$/, merge]
  ];

  function route(method, path, url, body, send) {
    for (const [verb, pattern, handle] of routes) {
      const match = verb === method && path.match(pattern);
      if (match) return handle(match, url, body, send);
    }
    return send(404, { message: "Not handled: " + method + " " + path });
  }

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.origin = "http://127.0.0.1:" + server.address().port;
  const fileAt = (ref, path) => {
    const commit = commits.get(refs.get(ref));
    const blob = commit && trees.get(commit.tree.sha)[path];
    return blob && blobs.get(blob);
  };
  // A commit someone else pushes to a branch, outside Flake Watch.
  const push = (branch, changes, verdict = "success") => {
    const parent = refs.get(branch);
    const entries = { ...trees.get(commits.get(parent).tree.sha) };
    for (const [path, content] of Object.entries(changes)) {
      const sha = hash(content);
      blobs.set(sha, content);
      entries[path] = sha;
    }
    const sha = makeCommit(makeTree(entries), [parent], "Pushed by someone else");
    verdictBySha.set(sha, verdict);
    refs.set(branch, sha);
    return sha;
  };
  return { url: server.origin, requests, refs, pulls, fileAt, push, close: () => server.close() };
}
