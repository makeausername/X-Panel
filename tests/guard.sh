#!/bin/sh
set -eu
target=https://github.com/makeausername/X-Panel.git
head=$(git rev-parse HEAD)
zero=0000000000000000000000000000000000000000
check() {
  echo "refs/heads/develop $1 refs/heads/$2 $3" | sh deploy/hooks/pre-push origin "$target" 2>/dev/null
}
check "$head" develop "$head"
check "$head" feature/check "$zero"
if check "$head" main "$head" || check "$zero" develop "$head"; then exit 1; fi
if git rev-parse --verify HEAD^ >/dev/null 2>&1; then
  parent=$(git rev-parse HEAD^)
  check "$head" develop "$parent"
  if check "$parent" develop "$head"; then exit 1; fi
fi
echo "PASS local branch guard"
