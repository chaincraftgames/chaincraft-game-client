#!/bin/sh
# Lists every import in <src-dir>/**/*.ts that is not a relative path or #lib/*, and exits 1 if there is any.
# Plain sh, grep and sed only, so it runs from a git hook without bun, node or any PATH setup.
dir=${1:?usage: check-browser-safe.sh <src-dir>}

bad=$(find "$dir" -name '*.ts' | while IFS= read -r file; do
  grep -vE '^[[:space:]]*(//|\*|/\*)' "$file" |
    grep -oE "(^|[^[:alnum:]_])(from|import|require)[[:space:]]*\(?[[:space:]]*[\"'][^\"']+[\"']" |
    sed -E "s/^.*[\"']([^\"']+)[\"']\$/\1/" |
    grep -vE '^(\./|\.\./|#lib/)' |
    awk -v f="$file" '{ print f " imports \"" $0 "\"" }'
done)

if [ -n "$bad" ]; then
  echo "$bad" >&2
  echo "@chaincraftgames/client-launch must stay browser-safe: src/ may import only its own modules (no node:, no builtins, no dependencies)." >&2
  exit 1
fi
