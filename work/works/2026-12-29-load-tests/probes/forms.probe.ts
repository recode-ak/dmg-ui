// OUT=/tmp/forms.jsonl HEAP_MB=0 bun test --timeout 600000 ./work/works/2026-12-29-load-tests/probes/forms.probe.ts
// Сравнение мер для «время не растёт быстрее текста»: на каждом образце — сырые замеры на 8000 и 64 000 знаков
// настенными часами, процессорным временем процесса и своего потока. HEAP_MB — балласт в куче (мусорщик).
// Порча — добавить --preload ./…/spoil.preload.ts и SPOIL=имя. Свод — forms-report.ts.
import { test } from 'bun:test';
import { appendFileSync } from 'node:fs';
import { MarkedText } from '../../../../packages/core/src/text/marked-text';
import type { MarkedFragment } from '../../../../packages/core/src/text/marked-text.types';

const rows = (size: number) => {
  let source = 'а';
  for (let n = 1; source.length < size; n++) source += `${'`'.repeat(n)}а`;
  return source;
};
const both = (source: string) => () => {
  MarkedText.parse(source);
  MarkedText.escape(source);
};
const UNITS = [
  '```x\n',
  '```',
  '*',
  '* ',
  '**а',
  '[',
  '[а](',
  '`',
  '~~',
  '~~а ',
  '\\',
  '> ',
  '> а\n',
  '#',
  '# ',
];
const CASES: [string, (size: number) => () => void][] = [
  ...UNITS.map((unit): [string, (size: number) => () => void] => [
    JSON.stringify(unit),
    (size) => both(unit.repeat(Math.ceil(size / unit.length))),
  ]),
  ['ряды', (size) => both(rows(size))],
  [
    'решётка',
    (size) => {
      const s = `#${' '.repeat(size)}`;
      return () => void MarkedText.words(s);
    },
  ],
  [
    'typed',
    (size) => {
      const fragments: MarkedFragment[] = [
        { text: '\\'.repeat(size + 1), styles: [] },
      ];
      for (let i = 0; i < size / 16; i++)
        fragments.push(
          { text: 'а\\\\\\', styles: ['bold'] },
          { text: ' ', styles: [] },
        );
      return () => void MarkedText.typed(fragments);
    },
  ],
];

const measure = (run: () => void) => {
  const wall = performance.now();
  const own = process.cpuUsage();
  const thread = process.threadCpuUsage();
  run();
  const t = process.threadCpuUsage(thread);
  const p = process.cpuUsage(own);
  return [
    performance.now() - wall,
    (p.user + p.system) / 1000,
    (t.user + t.system) / 1000,
  ];
};

const ballast: object[] = [];
for (let i = 0; i < Number(process.env.HEAP_MB ?? 0) * 8000; i++)
  ballast.push({ i, s: `s${i}`, a: [i] });
const rounds = Number(process.env.ROUNDS ?? 5);

test('замеры', () => {
  for (const [name, of] of CASES) {
    const [small, large] = [of(8000), of(64_000)];
    const at: number[][][] = [[], []];
    for (let k = 0; k < rounds; k++) {
      at[0]?.push(measure(small));
      at[1]?.push(measure(large));
    }
    appendFileSync(
      process.env.OUT ?? '/dev/stdout',
      `${JSON.stringify({ tag: process.env.TAG ?? '', name, at })}\n`,
    );
  }
  if (ballast.length < 0) throw new Error();
});
