// bun work/works/2026-12-29-load-tests/probes/forms-report.ts /tmp/forms.jsonl
// Свод forms.probe.ts: по каждой мере — худшее значение по образцам (и на каком).
import { readFileSync } from 'node:fs';

type Row = { tag: string; name: string; at: [number[][], number[][]] };
const rows = readFileSync(process.argv[2] ?? '', 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l) as Row);
const best = (xs: number[][], k: number, n = xs.length) =>
  Math.min(...xs.slice(0, n).map((x) => x[k] ?? 0));
const FORMS: [string, (r: Row) => number][] = [
  ['64k стена, мс', (r) => r.at[1][0]?.[0] ?? 0],
  ['64k процесс, мс', (r) => r.at[1][0]?.[1] ?? 0],
  ['64k поток, мс', (r) => r.at[1][0]?.[2] ?? 0],
  ['×8 стена, один', (r) => (r.at[1][0]?.[0] ?? 0) / (r.at[0][0]?.[0] ?? 1)],
  ['×8 стена, лучший', (r) => best(r.at[1], 0) / best(r.at[0], 0)],
  ['×8 процесс, лучший', (r) => best(r.at[1], 1) / best(r.at[0], 1)],
  ['×8 поток, один', (r) => (r.at[1][0]?.[2] ?? 0) / (r.at[0][0]?.[2] ?? 1)],
  ['×8 поток, лучший', (r) => best(r.at[1], 2) / best(r.at[0], 2)],
];
const tags = [...new Set(rows.map((r) => r.tag))];
const only = process.argv[3]?.split(',');
for (const tag of tags) {
  console.log(`\n${tag}`);
  for (const [form, of] of FORMS) {
    const all = rows
      .filter((r) => r.tag === tag && (!only || only.includes(r.name)))
      .map((r) => [of(r), r.name] as const)
      .sort((a, b) => b[0] - a[0]);
    const [worst] = all;
    console.log(
      `  ${form.padEnd(20)} худшее ${worst?.[0].toFixed(1).padStart(8)} ${worst?.[1].padEnd(9)} меньшее ${all.at(-1)?.[0].toFixed(1)}`,
    );
  }
}
