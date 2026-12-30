#!/usr/bin/env bash
# Пробы беседы: кладёт их рядом с кодом как zz-*, гонит и убирает за собой.
# Запуск из корня репо: bash work/works/2026-12-30-boty/probes/run.sh restart crash edge rollback long lost-show lost-screen
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
code=packages/chat-ui/src/conversation
trap 'rm -f "$code"/zz-*.ts' EXIT
cp "$here/scene.ts.txt" "$code/zz-scene.ts"
for name in "$@"; do
  cp "$here/$name.probe.ts.txt" "$code/zz-$name.test.ts"
  echo "=== $name"
  bun test "$code/zz-$name.test.ts" < /dev/null 2>&1 | cut -c1-400
done
