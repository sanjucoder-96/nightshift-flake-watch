// A small GitHub REST client for one repository. The token stays in this process:
// it is never written to disk, logged, or passed to Tirion.
export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function githubClient({ api, repository, token, request = fetch }) {
  async function call(method, path, body, accepted = []) {
    const response = await request(api + "/repos/" + repository + path, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + token,
        "x-github-api-version": "2022-11-28",
        "user-agent": "flake-watch",
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000)
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok && !accepted.includes(response.status)) {
      throw new GitHubError("GitHub answered " + response.status + " to " + method + " " + path.split("?")[0] +
        (data?.message ? ": " + data.message : ""), response.status);
    }
    return { status: response.status, data };
  }

  const encode = name => name.split("/").map(encodeURIComponent).join("/");
  return {
    async branchSha(branch) {
      const { status, data } = await call("GET", "/git/ref/heads/" + encode(branch), undefined, [404]);
      return status === 404 ? undefined : data.object.sha;
    },
    async fileText(path, ref) {
      const { status, data } = await call("GET", "/contents/" + encode(path) + "?ref=" + encodeURIComponent(ref), undefined, [404]);
      if (status === 404 || data.type !== "file") return undefined;
      return Buffer.from(data.content, "base64").toString("utf8");
    },
    async commit({ parent, files, message }) {
      const { data: parentCommit } = await call("GET", "/git/commits/" + parent);
      const tree = [];
      for (const [path, content] of Object.entries(files)) {
        const { data: blob } = await call("POST", "/git/blobs", { content, encoding: "utf-8" });
        tree.push({ path, mode: "100644", type: "blob", sha: blob.sha });
      }
      const { data: newTree } = await call("POST", "/git/trees", { base_tree: parentCommit.tree.sha, tree });
      const { data: created } = await call("POST", "/git/commits", { message, tree: newTree.sha, parents: [parent] });
      return created.sha;
    },
    createBranch: (branch, sha) => call("POST", "/git/refs", { ref: "refs/heads/" + branch, sha }),
    moveBranch: (branch, sha) => call("PATCH", "/git/refs/heads/" + encode(branch), { sha, force: false }),
    async pullRequestFor(owner, branch) {
      const { data } = await call("GET", "/pulls?state=all&per_page=10&head=" + encodeURIComponent(owner + ":" + branch));
      return data[0];
    },
    async openPullRequest(fields) {
      const { data } = await call("POST", "/pulls", fields);
      return data;
    },
    async pullRequest(number) {
      const { data } = await call("GET", "/pulls/" + Number(number));
      return data;
    },
    // Paths the commit changes since it left the base branch (a three-dot comparison).
    async changedFiles(base, head) {
      const { data } = await call("GET", "/compare/" + encode(base) + "..." + encode(head));
      return (data.files ?? []).map(file => file.filename);
    },
    async checkRuns(sha, name) {
      const { data } = await call("GET", "/commits/" + sha + "/check-runs?per_page=100&check_name=" + encodeURIComponent(name));
      return data.check_runs ?? [];
    },
    async checkAnnotations(checkId) {
      const { data } = await call("GET", "/check-runs/" + Number(checkId) + "/annotations?per_page=50");
      return data;
    },
    async merge(base, head, message) {
      const { status, data } = await call("POST", "/merges", { base, head, commit_message: message }, [204, 409]);
      return { status, sha: data?.sha };
    }
  };
}
