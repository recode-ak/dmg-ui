import { describe, expect, test } from 'bun:test';
import { join, resolve } from 'node:path';
import { ClientBundle } from './client-bundle';

// Сборка кусками (web-приложение): код раздела приезжает отдельно, и
// проверка запретных входов обязана видеть и его.

const ROOT = resolve(import.meta.dir, '../../../../../..');
const at = (name: string) =>
  join(ROOT, 'packages/example/src/runners/web', `__virtual_${name}.ts`);

const build = (lazy: string) =>
  ClientBundle.build({
    entry: at('entry'),
    files: {
      [at('entry')]:
        `export const load = () => import(${JSON.stringify(at('lazy'))}); export const one = 1;`,
      [at('lazy')]: lazy,
    },
    split: {},
  });

describe('ClientBundle.build кусками', () => {
  test('кусков несколько, вход — _app-<хеш>.js и первым, у ленивого куска свой вход', async () => {
    const bundle = await build('export const two = 2;');
    const chunks = bundle.chunks ?? [];

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]?.path).toMatch(/^_app-[\w-]+\.js$/);
    expect(chunks[0]?.code).toBe(bundle.code);
    const lazy = chunks.find((chunk) =>
      chunk.entryPoint?.endsWith('__virtual_lazy.ts'),
    );
    expect(lazy?.path).toMatch(/^_c-[\w-]+\.js$/);
    expect(bundle.code).toContain(`./${lazy?.path}`);
    expect(ClientBundle.violations(bundle)).toEqual([]);
  });

  test('node: в ленивом куске найден', async () => {
    const bundle = await build(
      "import { readFileSync } from 'node:fs'; export const a = readFileSync;",
    );

    expect(ClientBundle.violations(bundle).join('\n')).toContain('node:fs');
  });

  test('слово среды в ленивом куске найдено и названо с куском', async () => {
    const bundle = await build('export const e = () => process.cwd();');

    expect(ClientBundle.violations(bundle).join('\n')).toMatch(
      /_c-[\w-]+\.js.*process/,
    );
  });
});

describe('ClientBundle.build — сжатие', () => {
  const lazy =
    'export const twice = (argument: number) => {\n  const intermediate = argument + 1;\n  return intermediate * intermediate;\n};';

  test('кусками — вывод сжат', async () => {
    const bundle = await build(lazy);

    for (const chunk of bundle.chunks ?? []) {
      expect(chunk.code).not.toContain('intermediate');
      expect(chunk.code).not.toContain('\n  ');
    }
    expect(ClientBundle.violations(bundle)).toEqual([]);
  });

  test('одним файлом — без сжатия', async () => {
    const bundle = await ClientBundle.build({
      entry: at('entry'),
      files: { [at('entry')]: lazy },
    });

    expect(bundle.code).toContain('intermediate');
  });
});

describe('ClientBundle.violations — куски', () => {
  const chunk = (path: string, code: string, input: string) => ({
    path,
    code,
    inputs: [input],
  });
  const check = (chunks: ReturnType<typeof chunk>[]) =>
    ClientBundle.violations({
      inputs: chunks.flatMap((item) => item.inputs),
      imports: [],
      code: '',
      chunks,
    });
  const reactDom = 'node_modules/react-dom/cjs/react-dom-client.production.js';

  test('process. прощается только куску с react-dom', () => {
    expect(check([chunk('_c-a.js', 'process.emit();', reactDom)])).toEqual([]);
    expect(
      check([
        chunk('_c-a.js', 'process.emit();', reactDom),
        chunk('_c-b.js', 'process.emit();', 'packages/x.ts'),
      ]),
    ).toHaveLength(1);
  });

  test('прочие слова в куске с react-dom не прощаются', () => {
    expect(check([chunk('_c-a.js', 'Bun.serve();', reactDom)])).toHaveLength(1);
  });
});
