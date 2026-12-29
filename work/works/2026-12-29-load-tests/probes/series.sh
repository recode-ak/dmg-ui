#!/bin/sh
# flock "$HEAVY_RUN_LOCK" sh work/works/2026-12-29-load-tests/probes/series.sh [прогонов=2] [циклов на ядро=4]
# Серия полных прогонов при занятой машине: занятые циклы на каждом ядре и запись на диск с dsync.
# Перед каждым прогоном файлы репо вытеснены из кеша страниц (evict.py).
# Нагрузка — свои процессы, гаснет вместе со скриптом и сама через 290 с. Пишет время, код и красные.
cd "$(git rev-parse --show-toplevel)" || exit 1
runs=${1:-2}
loops=${2:-4}
junk=node_modules/.cache/load-junk
log=$(mktemp)
pids=""
stop() { [ -n "$pids" ] && kill $pids 2>/dev/null; wait 2>/dev/null; rm -f "$junk" "$log"; }
trap stop EXIT
trap 'exit 130' INT TERM
for _ in $(seq $(($(nproc) * loops))); do
  timeout 290 sh -c 'while :; do :; done' &
  pids="$pids $!"
done
timeout 290 sh -c "while :; do dd if=/dev/zero of=$junk bs=256k count=400 oflag=dsync 2>/dev/null; done" &
pids="$pids $!"
bad=0
for n in $(seq "$runs"); do
  python3 work/works/2026-12-29-load-tests/probes/evict.py packages checks docs
  started=$(date +%s)
  bun run check < /dev/null > "$log" 2>&1
  code=$?
  [ $code -eq 0 ] || bad=$((bad + 1))
  echo "прогон $n: код $code, $(($(date +%s) - started)) с, load $(cut -d' ' -f1 /proc/loadavg), $(command grep -aoE '[0-9]+ pass|[0-9]+ fail' "$log" | tr '\n' ' ')"
  command grep -aE '\(fail\)|timed out|error:' "$log" | head -20
done
echo "красных прогонов: $bad из $runs"
[ $bad -eq 0 ]
