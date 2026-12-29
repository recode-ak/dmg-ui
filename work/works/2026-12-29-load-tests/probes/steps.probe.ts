// SPOIL=run bun test --timeout 600000 --preload ./work/works/2026-12-29-load-tests/probes/spoil.preload.ts ./work/works/2026-12-29-load-tests/probes/steps.probe.ts
// Счёт шагов без часов: сколько раз разбор зовёт методы строк, массивов и RegExp на 8000 и 64 000 знаков.
// Линейно — около 8. Циклы по знакам (`line[i]`) и возвраты внутри одного RegExp счётчику не видны.
// Без порчи — без --preload и SPOIL.
import { test } from 'bun:test';
import { MarkedText } from '../../../../packages/core/src/text/marked-text';

let steps = 0;
const count = (proto: object, names: string[]) => {
  for (const name of names) {
    const own = Reflect.get(proto, name) as (...args: unknown[]) => unknown;
    Object.defineProperty(proto, name, {
      configurable: true,
      writable: true,
      value(this: unknown, ...args: unknown[]) {
        steps += 1;
        return Reflect.apply(own, this, args);
      },
    });
  }
};

test('шаги', () => {
  const units = [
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
  count(String.prototype, [
    'slice',
    'indexOf',
    'startsWith',
    'charAt',
    'charCodeAt',
    'codePointAt',
    'at',
    'match',
    'replace',
    'split',
    'trim',
    'includes',
    'search',
  ]);
  count(RegExp.prototype, ['exec', 'test']);
  count(Array.prototype, [
    'push',
    'filter',
    'indexOf',
    'map',
    'findIndex',
    'slice',
    'pop',
  ]);
  const of = (unit: string, size: number) => {
    const source = unit.repeat(Math.ceil(size / unit.length));
    steps = 0;
    MarkedText.parse(source);
    MarkedText.escape(source);
    return steps;
  };
  const out = units.map((unit) => {
    const [small, large] = [of(unit, 8000), of(unit, 64_000)];
    return `${JSON.stringify(unit)} ${small}→${large} ×${(large / small).toFixed(1)}`;
  });
  console.log(`${process.env.SPOIL ?? 'чисто'}\n  ${out.join('\n  ')}`);
});
