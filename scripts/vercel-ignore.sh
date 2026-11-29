#!/bin/bash
# Vercel "Ignored Build Step" (vercel.json ignoreCommand). Exit 0 = skip the build, anything else = build.
# Skips only when EVERY file changed since the last deployed commit is a note: docs/** or a top-level *.md
# (backlog/PLAN status commits). Anything unknown (no previous SHA, it's outside the shallow clone, git fails) builds.
prev="$VERCEL_GIT_PREVIOUS_SHA"
[ -n "$prev" ] || { echo "No previous deployment SHA: build"; exit 1; }
git cat-file -e "${prev}^{commit}" 2>/dev/null || { echo "Previous SHA not in clone: build"; exit 1; }
changed=$(git diff --name-only "$prev" HEAD) || exit 1
[ -n "$changed" ] || { echo "No file changes: build"; exit 1; }
if echo "$changed" | grep -qvE '^(docs/|[^/]+\.md$)'; then echo "Code changed: build"; exit 1; fi
echo "Only notes changed since $prev: skipping build"; exit 0
