import { basename, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

export function selectSuites(requested, prior, fallback) {
  const saved = prior && (prior.fixtures ?? [prior.fixture]);
  const suites = requested?.map(name => resolve(name)) ?? saved ?? [fallback];
  if (saved && !isDeepStrictEqual(saved, suites)) throw new Error("Run ID belongs to another suite list");
  if (!suites.length || new Set(suites.map(name => basename(name))).size !== suites.length) {
    throw new Error("Supply a nonempty list of suites with distinct directory names");
  }
  return suites;
}

export function scheduledSuite(fixtures, completed) {
  const fixture = fixtures[completed % fixtures.length];
  return { fixture, suite: basename(fixture), offset: Math.floor(completed / fixtures.length) };
}

export function advanceShift(state, now) {
  state.completed++;
  // Finish each tour before sleeping, even if the deadline fell during an agent call.
  if (state.completed % state.fixtures.length !== 0) {
    state.nextAt = now;
    return;
  }
  if (now >= state.deadline) state.finishedAt = now;
  state.nextAt = Math.min(state.deadline, now + state.interval);
}
