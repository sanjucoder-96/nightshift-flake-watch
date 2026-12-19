import { compare } from "semver";

// The feed arrives in publication order, with a later backport at the end.
const releases = ["2.0.0", "1.9.0", "1.10.0"];

export function byVersion() {
  return releases.sort(compare);
}

export function lastPublished() {
  return releases.at(-1);
}

export function publishedFirst() {
  return releases[0];
}

export function countReleases() {
  return releases.length;
}
