#!/bin/sh
# flock "$HEAVY_RUN_LOCK" sh work/works/2026-12-29-load-tests/probes/circle-cpu.sh
# «Круг на случайных текстах» на чистом коде: без нагрузки, при малой доле ядра (cgroup), при нехватке памяти
# и среди занятых циклов (4 на ядро). Пишет код, время потока (порог 5000 мс) и время теста (сторож 60 с).
cd "$(git rev-parse --show-toplevel)" || exit 1
here=work/works/2026-12-29-load-tests/probes
log=$(mktemp)
pids=""
stop() { [ -n "$pids" ] && kill $pids 2>/dev/null; wait 2>/dev/null; rm -f "$log"; }
trap stop EXIT
trap 'exit 130' INT TERM
run() {
  name=$1
  shift
  "$@" bun test --timeout 60000 --preload "./$here/circle-cpu.preload.ts" \
    packages/core/src/text/marked-text.link.test.ts -t 'круг на случайных' < /dev/null > "$log" 2>&1
  code=$?
  echo "$name: код $code, $(command grep -ao 'CPU потока, мс: [0-9]*' "$log"), $(command grep -aoE '^Ran .*' "$log"), load $(cut -d' ' -f1 /proc/loadavg)"
}
for n in 1 2 3; do run "без нагрузки" env; done
for q in 4 8 12 20 50; do
  for n in 1 2 3; do run "доля ядра $q %" systemd-run --user --scope -q -p "CPUQuota=$q%" -p RuntimeMaxSec=200; done
done
for n in 1 2 3; do run "память MemoryHigh=80M" systemd-run --user --scope -q -p MemoryHigh=80M -p RuntimeMaxSec=200; done
for _ in $(seq $(($(nproc) * 4))); do
  timeout 200 sh -c 'while :; do :; done' &
  pids="$pids $!"
done
sleep 5
for n in 1 2 3 4 5; do run "24+ занятых цикла" env; done
