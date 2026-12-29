#!/bin/sh
# sh work/works/2026-12-29-load-tests/probes/run-spoils.sh [порча…]
# Тесты разбора под каждой порчей: что покраснело. Без порчи — зелёные.
cd "$(git rev-parse --show-toplevel)" || exit 1
here=work/works/2026-12-29-load-tests/probes
[ $# -gt 0 ] || set -- $(command grep -oE '^  [a-z]+: \[' $here/spoil.const.ts | tr -d ' :[')
for name in "$@"; do
  echo "== $name"
  SPOIL=$name bun test --timeout 60000 --preload "./$here/spoil.preload.ts" packages/core/src/text < /dev/null 2>&1 |
    command grep -aE '^\(fail\)|нет порчи|не один|^ *[0-9]+ (pass|fail)'
done
