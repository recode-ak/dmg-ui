import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Контраст деталей экрана по формуле WCAG: переменные читаются из `parts.css`
// и темы учебного web-приложения, цвета `oklch()` переводятся в sRGB.

const ROOT = resolve(import.meta.dir, '..');
const PARTS = 'packages/web-ui/src/parts/parts.css';
const RUNNER = 'packages/example/src/runners/web-app';
/** Своё приложения — тема; раскладка красит фон страницы. */
const APP = `${RUNNER}/client/app.css`;
const PAGE = `${RUNNER}/page-kit/page.css`;

const read = (path: string) =>
  readFileSync(join(ROOT, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Объявления переменных блоков `:root` файла. */
const variables = (path: string): Map<string, string> =>
  new Map(
    [...read(path).matchAll(/:root\s*\{([^}]*)\}/g)].flatMap(([, body = '']) =>
      body
        .split(';')
        .map((line) => /^\s*(--[\w-]+)\s*:([\s\S]*)$/.exec(line))
        .filter((found) => found !== null)
        .map(
          ([, name = '', value = '']) =>
            [name, value.replace(/\s+/g, ' ').trim()] as const,
        ),
    ),
  );

type Theme = 'light' | 'dark';

/** Значение переменной с подставленными `var()`, `light-dark()` и `calc()`. */
const value = (
  from: ReadonlyMap<string, string>,
  name: string,
  theme: Theme,
): string => {
  const raw = from.get(name);
  if (raw === undefined) throw new Error(`нет переменной ${name}`);
  const flat = raw.replace(/var\((--[\w-]+)\)/g, (_, other: string) =>
    value(from, other, theme),
  );
  const counted = flat.replace(
    /calc\(\s*([\d.]+)\s*\*\s*([\d.]+)\s*\)/g,
    (_, a: string, b: string) => String(Number(a) * Number(b)),
  );
  const pair = /^light-dark\(\s*(oklch\([^)]*\))\s*,\s*(oklch\([^)]*\))\s*\)$/;
  const found = pair.exec(counted);
  if (!found) return counted;
  return (theme === 'light' ? found[1] : found[2]) ?? '';
};

/** Относительная яркость цвета `oklch()`: линейный sRGB, обрезанный по охвату. */
const luminance = (color: string): number => {
  const [, l = NaN, c = NaN, h = NaN] = (
    /^oklch\(\s*([\d.]+) ([\d.]+) ([\d.]+)\s*\)$/.exec(color) ?? []
  ).map(Number);
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (part: number) => Math.min(1, Math.max(0, part));
  const red =
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short;
  const green =
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short;
  const blue =
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short;
  return 0.2126 * clamp(red) + 0.7152 * clamp(green) + 0.0722 * clamp(blue);
};

const contrast = (one: string, other: string): number => {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort(
    (x, y) => x - y,
  );
  return (high + 0.05) / (low + 0.05);
};

/** Пары «что — на чём» и наименьший контраст. */
const PAIRS: readonly (readonly [string, string, number])[] = [
  ['ink', 'paper', 4.5],
  ['ink', 'fill', 4.5],
  ['muted', 'paper', 4.5],
  ['muted', 'fill', 4.5],
  ['muted', 'sheet', 4.5],
  ['action-ink', 'action', 4.5],
  ['action-ink', 'action-press', 4.5],
  ['alert', 'paper', 4.5],
  ['alert', 'sheet', 4.5],
  ['edge', 'paper', 3],
  ['edge', 'sheet', 3],
  ['edge', 'fill', 3],
];

const THEMES = {
  пакета: variables(PARTS),
  примера: new Map([...variables(PARTS), ...variables(APP)]),
};

describe('контраст деталей экрана', () => {
  it('счёт сходится с известным: чёрный на белом — 21', () => {
    expect(contrast('oklch(0 0 0)', 'oklch(1 0 0)')).toBeCloseTo(21, 1);
  });

  for (const [whose, from] of Object.entries(THEMES)) {
    for (const theme of ['light', 'dark'] as const) {
      it(`тема ${whose}, ${theme}: каждая пара не ниже порога`, () => {
        const low = PAIRS.map(([fore, back, needed]) => ({
          pair: `${fore} на ${back}`,
          needed,
          got: contrast(
            value(from, `--dmg-${fore}`, theme),
            value(from, `--dmg-${back}`, theme),
          ),
        })).filter(({ got, needed }) => !(got >= needed));

        expect(low).toEqual([]);
      });
    }
  }

  it('пример меняет только тему продукта и красит фон страницы ролью', () => {
    expect([...variables(APP).keys()].sort()).toEqual([
      '--dmg-action',
      '--dmg-action-ink',
      '--dmg-action-press',
      '--dmg-font',
      '--dmg-tone-c',
      '--dmg-tone-h',
    ]);
    expect([...variables(PAGE).keys()]).toEqual([]);
    expect(read(PAGE)).toContain('var(--dmg-paper)');
  });
});
