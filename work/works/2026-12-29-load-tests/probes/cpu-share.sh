#!/bin/sh
# flock "$HEAVY_RUN_LOCK" sh work/works/2026-12-29-load-tests/probes/cpu-share.sh 8 5000
# example-dialog-views при доле ядра $1 % и пределе теста $2 мс. Два круга (--rerun-each 2): во втором модули уже
# загружены, как в полном прогоне, — CH-01 не возвращается в цикл событий, и Bun сверяет его с пределом.
cd "$(git rev-parse --show-toplevel)" || exit 1
systemd-run --user --scope -q -p "CPUQuota=$1%" -p RuntimeMaxSec=200 bun test --rerun-each 2 --timeout "$2" \
  packages/example/src/runners/dialog/example-dialog-views.test.ts < /dev/null 2>&1 | command grep -aE '^\(fail|timed|^Ran|^ *[0-9]+ (pass|fail)'
