#!/bin/bash
# Prints the CI status of the latest commit on origin/main (last line: "<status> <summary>").
cd "$(dirname "$0")/.." || exit 1
h=$(git ls-remote origin refs/heads/main | cut -c1-40)
gh run list --workflow ci.yml --commit "$h" --limit 1 --json status,conclusion,url,displayTitle \
  --jq 'if length == 0 then "pending waiting for run" else .[0] | if .status != "completed" then "running \(.displayTitle)" elif .conclusion == "success" then "passed \(.displayTitle)" else "failed \(.conclusion) \(.url)" end end' \
  | sed "s/\$/ (${h:0:7})/"
