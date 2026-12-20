#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

benchmark=benchmarks/web-downloader
upstream=https://github.com/SeoWeb/Web-Downloader-Extension.git
before=3927039f88a1b93d3c5ffae77bdbfe3811f269eb
after=b6769962679418e6e688c50d630c5822d736df4e
# Keep upstream test files out of Node's default test discovery.
mkdir -p node_modules/.cache
scratch=$(mktemp -d node_modules/.cache/web-downloader.XXXXXXXX)
git init --quiet --bare "$scratch/upstream.git"
git -C "$scratch/upstream.git" fetch --quiet --depth=2 "$upstream" "$after"
[[ "$(git -C "$scratch/upstream.git" rev-parse FETCH_HEAD^)" == "$before" ]]

prepare_fixture() {
  local label=$1
  local revision=$2
  local fixture="$scratch/$label"
  mkdir -p "$fixture/source"
  cp "$benchmark"/{cases.mjs,reporter.mjs,test-cases.json} "$fixture/"
  git -C "$scratch/upstream.git" archive "$revision" | tar -x -C "$fixture/source"
  (cd "$fixture/source" && npm exec --yes --package=pnpm@10.34.6 -- pnpm install --frozen-lockfile --ignore-scripts >&2)
}

prepare_fixture web-downloader-before "$before"
prepare_fixture web-downloader-fixed "$after"
node scripts/scan.mjs --fixture "$scratch/web-downloader-before" --fixture "$scratch/web-downloader-fixed"
