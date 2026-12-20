// Vitest reports skipped cases too. Retain only tests that actually ran.
export default class OrderReporter {
  #cases = [];
  #finished = [];

  onTestCaseReady(test) {
    this.#cases.push(test);
  }

  onTestCaseResult(test) {
    const { state, errors } = test.result();
    if (state !== "passed" && state !== "failed") return;
    const failure = errors?.[0];
    const diagnostic = test.diagnostic();
    this.#finished.push({
      name: test.fullName,
      passed: state === "passed",
      expected: failure?.expected,
      actual: failure?.actual ?? failure?.message,
      start: this.#cases.indexOf(test),
      repeated: Boolean(diagnostic?.retryCount || diagnostic?.repeatCount),
      concurrent: Boolean(test.options.concurrent)
    });
  }

  onTestRunEnd(modules, errors, reason) {
    const [file] = modules;
    const output = {
      file: file?.moduleId,
      complete: modules.length === 1 && !errors.length && !file.errors().length && reason !== "interrupted",
      tests: this.#finished
    };
    console.log("FLAKE_WATCH_RESULT " + JSON.stringify(output));
  }
}
