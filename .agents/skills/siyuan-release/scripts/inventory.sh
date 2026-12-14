#!/usr/bin/env bash
# Run in the repository root with the previous published tag or verified commit.
set -euo pipefail
base=$(git rev-parse --verify --end-of-options "${1:?pass previous release tag or commit}^{commit}")
if ! git merge-base --is-ancestor "$base" HEAD; then
  echo "Previous release $base is not an ancestor of HEAD. Check tags and fetch full history." >&2
  exit 1
fi
printf 'Previous release %s\nCandidate HEAD %s\n' "$base" "$(git rev-parse HEAD)"
git log --reverse --format='%h %s' "$base..HEAD"
printf '\nNet changes including tracked working tree changes\n'
git diff --stat "$base" --
printf '\nOutstanding files including untracked inputs\n'
git status --short --untracked-files=all
