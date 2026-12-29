#!/bin/sh
# flock "$HEAVY_RUN_LOCK" sh work/works/2026-12-29-load-tests/probes/forms-load.sh /tmp/forms.jsonl
# Меры forms.probe.ts без нагрузки и под своей: доля ядра (cgroup), занятые ядра, балласт в куче, нехватка памяти.
cd "$(git rev-parse --show-toplevel)" || exit 1
here=work/works/2026-12-29-load-tests/probes
export OUT="$1" ROUNDS=3
probe="bun test --timeout 600000 ./$here/forms.probe.ts"
pids=""
stop() { kill $pids 2>/dev/null; pids=""; }
trap stop EXIT INT TERM
busy() { for _ in $(seq "$1"); do timeout 100 sh -c 'while :; do :; done' & pids="$pids $!"; done; }
scope() { TAG="$1" HEAP_MB="$2" systemd-run --user --scope -q -p RuntimeMaxSec=100 -p "$3" $probe < /dev/null > /dev/null 2>&1; echo "$1: код $? load $(cut -d' ' -f1 /proc/loadavg)"; }
scope "без нагрузки" 0 CPUQuota=800%
scope "балласт в куче" 100 CPUQuota=800%
scope "20% ядра" 0 CPUQuota=20%
scope "20% ядра, балласт" 40 CPUQuota=20%
busy 24
scope "24 занятых цикла" 0 CPUQuota=800%
scope "24 занятых цикла, балласт" 100 CPUQuota=800%
stop
scope "нехватка памяти, балласт" 100 MemoryHigh=250M
