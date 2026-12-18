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
