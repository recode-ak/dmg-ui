import { readFileSync } from 'node:fs';
import { DEV_CLOCK_TEXTS } from '../dev/dev-clock.const';
import { DevPersonas } from '../dev/dev-personas';
import { DEV_PERSONAS_TEXTS } from '../dev/dev-personas.const';
import type { ChatCase } from '../testing/case/chat-case.types';
import { ChatCaseSchema } from '../testing/case/chat-case-schema';
import type { LiveConfig, LiveTexts } from './page/live-run.types';

const PREFIX = 'dmg-ui/tg-bot/live';
/** Каталог кода вкладки: от него — пути исходников и их импортов. */
const PAGE = new URL('./page/', import.meta.url);

/** Исходник панели: путь от `page/` (как в импорте, с `.ts`) и текст. */
export type LiveSource = { readonly name: string; readonly text: string };

/** Импорт в выводе транспилятора: путь — первая группа. */
const IMPORT = /^import\s[\s\S]*?\sfrom\s*["']([^"']+)["'];?[ \t]*$/gm;
/** `export` перед объявлением. */
const EXPORT =
  /^export\s+(?=(?:abstract\s+)?(?:class|const|let|function|async\s+function)\s)/gm;
/** Что осталось от модуля после разбора — форма панели нарушена. */
const MODULE = /^\s*(?:import|export)\b/m;

/** Тексты dev-режима (D-UI-213), которые панель шлёт и узнаёт. */
const TEXTS: LiveTexts = {
  persona: DEV_PERSONAS_TEXTS.command,
  list: DEV_PERSONAS_TEXTS.list,
  listBefore: DEV_PERSONAS_TEXTS.listBefore,
  switched: DEV_PERSONAS_TEXTS.switched('{name}', '{key}'),
  mark: DevPersonas.mark('{name}'),
  clock: DEV_CLOCK_TEXTS.command,
  clockStatus:
    DEV_CLOCK_TEXTS.status('{shift}', '', '').split('{shift}')[0] ?? '',
  clockFailed: DEV_CLOCK_TEXTS.failed,
};

/**
 * Сборка скрипта панели без сборщика (D-UI-214): исходники `page/` и подпись
 * сверки мира `ChatLabel` по порядку — TS в JS транспилятором Bun, импорты
 * друг друга сняты (файлы идут в одной области), иных нет; кейс — JSON-данными.
 */
export class LiveScript {
  /** Исходники панели от `page/` по порядку: каждый видит объявленное выше. */
  static readonly FILES = [
    '../../testing/case/chat-label.ts',
    '../../testing/case/chat-step-label.ts',
    './live-text.ts',
    './live-persons.ts',
    './live-run.ts',
    './live-k-chat.ts',
    './live-keys.ts',
    './live-frame.ts',
    './live-words.ts',
    './live-parts.ts',
    './live-steps.ts',
    './live-panel.ts',
  ] as const;

  private constructor() {}

  /** Исходники панели из пакета. */
  static sources(): LiveSource[] {
    return LiveScript.FILES.map((name) => ({
      name,
      text: readFileSync(new URL(name, PAGE), 'utf8'),
    }));
  }

  /** Тело скрипта; импорт не из сборки или иной экспорт — исключение с файлом. */
  static join(sources: readonly LiveSource[]): string {
    const names = new Set(sources.map((s) => s.name));
    const transpiler = new Bun.Transpiler({ loader: 'ts', target: 'browser' });
    return sources
      .map(({ name, text }) => {
        const js = transpiler
          .transformSync(text)
          .replace(IMPORT, (_all, from: string) => {
            if (names.has(`${from}.ts`)) return '';
            throw new Error(`${PREFIX}: ${name}: импорт вне панели «${from}»`);
          })
          .replace(EXPORT, '');
        if (MODULE.test(js)) {
          throw new Error(
            `${PREFIX}: ${name}: импорт или экспорт вне формы панели`,
          );
        }
        return `// ${name}\n${js.trim()}`;
      })
      .join('\n\n');
  }

  /** Конфиг JSON-литералом: `<`, U+2028 и U+2029 — экранированы. */
  static data(config: LiveConfig): string {
    return JSON.stringify(config).replace(
      /[<\u2028\u2029]/g,
      (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
    );
  }

  /** Скрипт: IIFE, значение — итог встраивания панели. */
  static wrap(body: string, config: LiveConfig): string {
    return `(() => {\n'use strict';\n${body}\n\nreturn LivePanel.mount(globalThis, ${LiveScript.data(config)});\n})()\n`;
  }
}

/**
 * Текст скрипта панели живого прогона с кейсом (D-UI-214): кейс сверяется
 * схемой языка до сборки (`ChatCase: …`). Агент вставляет текст во вкладку
 * web Telegram с открытым чатом dev-бота (`javascript_tool`).
 */
export const liveWalk = (chatCase: ChatCase): string => {
  const parsed = ChatCaseSchema.parse(chatCase);
  return LiveScript.wrap(LiveScript.join(LiveScript.sources()), {
    case: parsed,
    texts: TEXTS,
  });
};
