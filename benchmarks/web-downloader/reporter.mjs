// Vitest emits this event in execution order. Skipped tests are outside the selected pair.
export default class OrderReporter {
  onTestCaseResult(testCase) {
    const { state, errors } = testCase.result();
    if (state !== "passed" && state !== "failed") return;

    const { expected, actual, message } = errors?.[0] ?? {};
    const record = { name: testCase.name, passed: state === "passed", expected, actual, message };
    console.log("FLAKE_WATCH_CASE " + JSON.stringify(record));
  }
}
