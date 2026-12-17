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
