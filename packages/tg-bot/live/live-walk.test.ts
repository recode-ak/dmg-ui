import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { DevPersonas } from '../dev/dev-personas';
import type { ChatCase } from '../testing/case/chat-case.types';
import { LiveScript, liveWalk } from './live-walk';
import { LivePersons } from './page/live-persons';

// Скрипт панели живого прогона (D-UI-214): кейс сверен схемой и вставлен
// данными; исходники `page/` собраны без сборщика; сети и модулей нет.

const CASE: ChatCase = {
  title: 'Поручение',
  version: 2,
  steps: [{ who: 'anna', say: '/start', expectBtn: '✅ Выполнить' }],
};

/** Конфиг из текста скрипта — тем же разбором, что у JS. */
const config = (script: string): { case: ChatCase; texts: unknown } => {
  const at = script.lastIndexOf('LivePanel.mount(globalThis, ');
  const literal = script.slice(
    at + 'LivePanel.mount(globalThis, '.length,
    script.lastIndexOf(');'),
  );
  return JSON.parse(literal);
};

describe('liveWalk', () => {
  test('кейс мимо схемы — отказ схемы до сборки', () => {
    const broken = {
      ...CASE,
      steps: [{ who: 'anna', say: '/start', go: () => {} }],
    } as unknown as ChatCase;

    expect(() => liveWalk(broken)).toThrow('ChatCase: шаг 1, go: лишнее поле');
  });

  test('строки кейса с кавычками, </script>, U+2028, U+2029 и ${ — данными, те же после разбора', () => {
    const hostile: ChatCase = {
      title: `a"b</script><img src=x onerror=alert(1)>\u2028$\{x}\``,
      version: 1,
      steps: [{ who: 'anna', say: '"); alert(1); ("\u2029' }],
    };

    const script = liveWalk(hostile);

    expect(config(script).case).toEqual(hostile);
    expect(script).not.toContain('</script>');
    expect(script).not.toContain('\u2028');
    expect(script).not.toContain('\u2029');
  });

  test('тексты dev-режима — из констант dev-режима', () => {
    expect(config(liveWalk(CASE)).texts).toEqual({
      persona: '/persona',
      list: 'Персоны: /persona <номер или ключ>',
      listBefore: 'Персоны: /persona <ключ>',
      switched: 'Дальше ты — {name} ({key}).',
      mark: '→ {name}\n',
      clock: '/clock',
      clockStatus: 'Часы: ',
      clockFailed:
        'Колбэк сдвига не удался: часы сдвинуты, наступившие задания могли не пройти; подробности в логе.',
    });
  });

  test('скрипт без сети и модулей: ни fetch, ни сокета, ни import', () => {
    const script = liveWalk(CASE);

    expect(script).not.toMatch(
      /\bfetch\b|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimport\b|\bexport\b|\brequire\(/,
    );
  });

  test('вне вкладки (документа нет) — итог встраивания, не бросок', () => {
    // biome-ignore lint/security/noGlobalEval: скрипт панели исполняется так же, как его исполнит `javascript_tool`, — глобально.
    const global = eval;
    const result = global(liveWalk(CASE));

    expect(result).toBe(
      'dmg-ui/tg-bot/live: документа нет — скрипт встраивается во вкладку web Telegram',
    );
  });
});

describe('LiveScript — сборка без сборщика', () => {
  test('в сборке — подпись сверки и подпись шага мира первыми, затем каждый исходник page/, кроме тестов, типов и фикстур', () => {
    const files = readdirSync(new URL('./page/', import.meta.url))
      .filter(
        (f) => f.endsWith('.ts') && !/\.(test|types|fixture)\.ts$/.test(f),
      )
      .map((f) => `./${f}`)
      .sort();

    const [label, step, ...page]: string[] = [...LiveScript.FILES];

    expect([label, step]).toEqual([
      '../../testing/case/chat-label.ts',
      '../../testing/case/chat-step-label.ts',
    ]);
    expect(page.sort()).toEqual(files);
  });

  test.each([
    [
      "import { x } from '../y';\nexport const a = x;",
      './a.ts: импорт вне панели «../y»',
    ],
    [
      "import { x } from 'valibot';\nexport const a = x;",
      './a.ts: импорт вне панели «valibot»',
    ],
    [
      "import { x } from './c';\nexport const a = x;",
      './a.ts: импорт вне панели «./c»',
    ],
    [
      'const a = 1;\nexport { a };',
      './a.ts: импорт или экспорт вне формы панели',
    ],
    [
      "import { b } from 'x/b';\nexport const a = b;",
      './a.ts: импорт вне панели «x/b»',
    ],
  ])('%p — отказ', (text, error) => {
    expect(() =>
      LiveScript.join([
        { name: './a.ts', text },
        { name: './b.ts', text: 'export const b = 1;' },
      ]),
    ).toThrow(`dmg-ui/tg-bot/live: ${error}`);
  });

  test('импорт из сборки (соседа и вне page/) и import type — сняты, export — тоже', () => {
    const body = LiveScript.join([
      { name: '../c/c.ts', text: 'export const c = 1;' },
      { name: './b.ts', text: 'export const b = 1;' },
      {
        name: './a.ts',
        text: "import type { T } from '../t';\nimport { b } from './b';\nimport { c } from '../c/c';\nexport class A { v: T = b + c; }",
      },
    ]);

    expect(body).not.toMatch(/\bimport\b|\bexport\b/);
    expect(body).toContain('class A');
  });

  test('исходники — по порядку, каждый со своей строкой имени, через пустую строку', () => {
    const body = LiveScript.join([
      { name: './b.ts', text: 'export const b = 1;' },
      { name: './a.ts', text: 'export const a = 2;' },
    ]);

    expect(body).toBe('// ./b.ts\nconst b = 1;\n\n// ./a.ts\nconst a = 2;');
  });
});

// Пара: что напечатал dev-режим, то разобрала панель — те же имена.
describe('список персон: напечатал DevPersonas — разобрал LivePersons', () => {
  const persons = {
    anna: { telegram: 101, name: 'Анна (Аня)' },
    ivan: { telegram: 102, name: 'Иван (', role: 'гость' },
    petr: { telegram: 103, name: 'Пётр — "старший" «П»' },
    mentor: { telegram: 104, name: 'Мария', role: 'ментор (поток 1)' },
    smile: { telegram: 105, name: 'Смайл :)' },
    '10': { telegram: 106, name: 'Десятый', role: 'студент' },
  };

  test('ключ → имя, без номера и роли', async () => {
    const dev = new DevPersonas({
      dev: 1,
      persons,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
    } as unknown as ConstructorParameters<typeof DevPersonas>[0]);
    const result = await dev.receive({
      message: {
        from: { id: 1 },
        chat: { id: 1, type: 'private' },
        text: '/persona',
      },
    });
    const reply = (result as { reply: { text: string } }).reply.text;
    const texts = config(liveWalk(CASE)).texts as Parameters<
      typeof LivePersons.parse
    >[1];

    expect([...(LivePersons.parse(reply, texts) ?? [])].sort()).toEqual(
      Object.entries(persons)
        .map(([key, person]): [string, string] => [key, person.name])
        .sort(),
    );
  });
});
