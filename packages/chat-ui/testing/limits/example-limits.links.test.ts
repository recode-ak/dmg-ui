import { describe, expect, test } from 'bun:test';
import type { MessengerCapabilities } from 'dmg-ui/chat-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  OWNER,
  UserCardScreenDef,
} from 'dmg-ui/example';
import { ChatExamples, ExampleLimits, MemoryMessenger } from '../index';

// CH-01 для кнопок-ссылок экрана (D-UI-142, D-UI-168): ссылка — действие-ссылка
// Def, её адрес — из данных примера. Подпись ссылки (из Def) меряется по
// `options.label`, адрес — по `links.url` в байтах UTF-8; нарушение — строка
// «сообщение N, ссылка K: длиннее лимита (длина из предела единица)» без
// подписи и адреса (ERR-07). Число ссылок — не нарушение (число вариантов
// раскладывает беседа); у мессенджера без `links` адрес не меряется: ссылка —
// текст сообщения. Образец — карточка пользователя учебного набора, пример
// `active`: подпись «Страница пользователя» (21 графема), адрес — 62 байта.

const EDITING = MemoryMessenger.editing().capabilities;
const USER = 'exampleUi/users/userCard';
const LABEL = UserCardScreenDef.actions.page.label;
const PAGE_URL = `https://example.org/users/${OWNER}`;

const EXAMPLES = await ChatExamples.collect({
  set: ExampleUiSetDef,
  codes: exampleCodes(),
});

const limits = new ExampleLimits(EXAMPLES);
const views = exampleDialogViews();

const tight = (
  over: Partial<MessengerCapabilities>,
): MessengerCapabilities => ({ ...EDITING, name: 'memory-tight', ...over });

/** Строки CH-01 о ссылках карточки пользователя. */
const linkLines = (capabilities: MessengerCapabilities) =>
  limits
    .check(views, capabilities)
    .filter(
      (line) =>
        line.includes(`: экран ${USER}, пример `) && line.includes(', ссылка '),
    );

describe('CH-01: кнопка-ссылка экрана', () => {
  test('ссылка примера в лимитах — строк о ней нет', () => {
    expect(linkLines(EDITING)).toEqual([]);
  });

  test('подпись ссылки длиннее options.label — строка с номерами сообщения и ссылки, длиной и пределом', () => {
    const lines = linkLines(
      tight({
        options: { ...EDITING.options, label: { max: 10, unit: 'grapheme' } },
      }),
    );

    expect(LABEL).toBe('Страница пользователя');
    expect(lines).toEqual([
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1, ссылка 1: длиннее лимита (21 из 10 grapheme)`,
    ]);
  });

  test('адрес длиннее links.url — строка с длиной в байтах и пределом', () => {
    expect(linkLines(tight({ links: { url: 30 } }))).toEqual([
      `CH-01: набор exampleUi: экран ${USER}, пример active: сообщение 1, ссылка 1: длиннее лимита (62 из 30 utf8)`,
    ]);
  });

  test('адрес ровно на пределе — строк нет', () => {
    expect(linkLines(tight({ links: { url: PAGE_URL.length } }))).toEqual([]);
  });

  test('ссылок больше options.max — не нарушение: число вариантов раскладывает беседа', () => {
    expect(
      linkLines(tight({ options: { ...EDITING.options, max: 1 } })),
    ).toEqual([]);
  });

  test('мессенджер без links: адрес не меряется, ссылка — часть текста', () => {
    const { links, ...bare } = EDITING;

    expect(linkLines({ ...bare, name: 'memory-bare' })).toEqual([]);
  });

  test('текст нарушения не содержит подписи и адреса ссылки (ERR-07)', () => {
    const lines = linkLines(
      tight({
        options: { ...EDITING.options, label: { max: 5, unit: 'grapheme' } },
        links: { url: 10 },
      }),
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(LABEL);
      expect(line).not.toContain('example.org');
      expect(line).not.toContain(OWNER);
    }
  });
});
