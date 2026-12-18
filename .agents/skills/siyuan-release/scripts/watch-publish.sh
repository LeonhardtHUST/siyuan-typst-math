#!/usr/bin/env bash
# Read only the Release workflow. A separate validation or registry check
# must never prolong a successful publish.
set -euo pipefail
repo=${GH_REPO:?set GH_REPO to the release repository}
sha=$(git rev-parse --verify --end-of-options "${1:?pass the merge commit}^{commit}")
for attempt in {1..30}; do
  run=$(gh run list -R "$repo" --workflow release.yml --commit "$sha" --event push \
    --json databaseId --jq '.[0].databaseId // empty')
  [[ -n $run ]] && break
  sleep 6
done
[[ -n $run ]] || { echo 'Release workflow not found' >&2; exit 1; }
echo "Release run $run"
while true; do
  result=$(gh run view "$run" -R "$repo" --json headSha,status,jobs | node -e '
    const run = JSON.parse(require("node:fs").readFileSync(0,"utf8"));
    if (run.headSha !== process.argv[1]) throw Error("Unexpected release commit");
    const job = run.jobs.find(job => job.name === "Publish release");
    const done = ["Create GitHub release","Publish to npm with provenance"].every(name =>
      job?.steps.some(step => step.name === name && step.conclusion === "success"));
    console.log(done ? "published" : job?.status === "completed" || run.status === "completed" ? "unpublished" : "pending");
  ' "$sha")
  case "$result" in
    published) echo 'GitHub Release and npm publish succeeded'; exit 0 ;;
    unpublished) echo 'Release did not complete both publish steps' >&2; exit 1 ;;
    pending) sleep 12 ;;
  esac
done
