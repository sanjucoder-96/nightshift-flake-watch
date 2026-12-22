// Read the project's latest default-branch analysis. A local patch needs its own CI run.
export async function readQualityGate(project, request = fetch) {
  if (!project) return { status: "unconfigured" };
  const url = new URL("https://sonarcloud.io/api/qualitygates/project_status");
  url.searchParams.set("projectKey", project);
  try {
    const response = await request(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return { project, status: "unavailable", httpStatus: response.status };
    const { projectStatus } = await response.json();
    const failures = (projectStatus.conditions ?? [])
      .filter(({ status }) => status === "ERROR")
      .map(({ metricKey, actualValue }) => ({ metricKey, actualValue }));
    return { project, status: projectStatus.status ?? "unknown", failures };
  } catch {
    return { project, status: "unavailable" };
  }
}

// Require SonarQube Cloud's own GitHub App, the selected project and the exact main revision.
function matchesCheck(check, project, revision) {
  if (check.app?.id !== 12526 || check.app.slug !== "sonarqubecloud" ||
      check.head_sha !== revision || check.name !== "SonarCloud Code Analysis") return false;
  const location = new URL(check.details_url);
  return location.origin === "https://sonarcloud.io" &&
    location.searchParams.get("id") === project && location.searchParams.get("branch") === "main";
}

export async function revisionGate(project, repository, revision, request = fetch) {
  const evidence = { project, revision, source: "GitHub Checks", status: "unavailable" };
  if (!/^[\w-]+\/[\w.-]+$/.test(repository) || !/^[0-9a-f]{40}$/.test(revision)) return evidence;
  const url = "https://api.github.com/repos/" + repository + "/commits/" + revision + "/check-runs";
  try {
    const response = await request(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) return { ...evidence, httpStatus: response.status };
    const { check_runs: checks } = await response.json();
    const matches = checks.filter(check => matchesCheck(check, project, revision));
    if (matches.length !== 1) return evidence;
    const [check] = matches;
    const result = { ...evidence, checkId: check.id, title: check.output?.title };
    if (check.status !== "completed") return { ...result, status: "pending" };
    if (check.conclusion === "failure") return { ...result, status: "ERROR" };
    if (check.conclusion === "success" && result.title === "Quality Gate passed") {
      return { ...result, status: "OK" };
    }
    return result;
  } catch {
    return evidence;
  }
}

async function sonarJson(base, path, params, request) {
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const token = process.env.FLAKE_WATCH_SONAR_TOKEN;
  const headers = token ? { authorization: "Bearer " + token } : {};
  try {
    const response = await request(url, { headers, signal: AbortSignal.timeout(15000) });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

// What SonarQube found on one pull request: failed gate conditions, open issues and unreviewed hotspots.
export async function pullRequestFindings(base, project, pullRequest, request = fetch) {
  const scope = { pullRequest };
  const [gate, issues, hotspots] = await Promise.all([
    sonarJson(base, "/api/qualitygates/project_status", { projectKey: project, ...scope }, request),
    sonarJson(base, "/api/issues/search", { componentKeys: project, resolved: "false", ps: 50, ...scope }, request),
    sonarJson(base, "/api/hotspots/search", { projectKey: project, status: "TO_REVIEW", ps: 50, ...scope }, request)
  ]);
  const local = component => String(component ?? "").slice(project.length + 1);
  return {
    conditions: (gate?.projectStatus?.conditions ?? []).filter(item => item.status === "ERROR")
      .map(({ metricKey, actualValue, errorThreshold }) => ({ metricKey, actualValue, errorThreshold })),
    issues: (issues?.issues ?? []).map(item => ({
      path: local(item.component), line: item.line, rule: item.rule, severity: item.severity, message: item.message
    })),
    hotspots: (hotspots?.hotspots ?? []).map(item => ({
      path: local(item.component), line: item.line, rule: item.ruleKey, message: item.message
    }))
  };
}
