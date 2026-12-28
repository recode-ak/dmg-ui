import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'svelte/compiler';

// Разметку пакета в памяти не смонтировать (DOM в тестах нет): здесь —
// только то, что каждый компонент собирается в режиме рун без замечаний.
// Типы проверяет `tslint`, поведение в узле — браузерные тесты.

const files = readdirSync(import.meta.dir).filter((name) =>
  name.endsWith('.svelte'),
);

describe('компоненты web-svelte', () => {
  it('рамка модуля и место на месте', () => {
    expect(files.sort()).toEqual(['Frame.svelte', 'ModulePlace.svelte']);
  });

  it.each(files)('%s собирается для клиента без предупреждений', (name) => {
    const source = readFileSync(join(import.meta.dir, name), 'utf8');

    const { warnings } = compile(source, {
      filename: name,
      generate: 'client',
      runes: true,
    });

    expect(warnings.map((w) => w.message)).toEqual([]);
  });
});
