import { describe, expect, test } from 'bun:test';
import {
  AppChatViews,
  type ChatViews,
  type MessageLink,
  type MessengerCapabilities,
  ScreenPresenter,
} from 'dmg-ui/chat-ui';
import {
  ExampleUiSetDef,
  ExampleWindowedUiAppDef,
  exampleCodes,
  TaskCardScreenDef,
  todoChatViews,
} from 'dmg-ui/example';
import { ChatExamples, ExampleLimits, MemoryMessenger } from '../index';

// CH-01 для кнопок-ссылок экрана (D-UI-142): подпись ссылки меряется по
// `options.label`, адрес — по `links.url` в байтах UTF-8; нарушение — строка
// «сообщение N, ссылка K: длиннее лимита (длина из предела единица)» без
// подписи и адреса (ERR-07). Число ссылок — не нарушение (число вариантов
// раскладывает беседа); у мессенджера без `links` адрес не меряется: ссылка —
// текст сообщения.

const EDITING = MemoryMessenger.editing().capabilities;
const CARD = 'exampleUi/todo/taskCard';

const EXAMPLES = await ChatExamples.collect({
  set: ExampleUiSetDef,
  codes: exampleCodes(),
});

const limits = new ExampleLimits(EXAMPLES);

const tight = (
  over: Partial<MessengerCapabilities>,
): MessengerCapabilities => ({ ...EDITING, name: 'memory-tight', ...over });

/** Карточка задачи со ссылками вместо вариантов; сборка — приложение `exampleWindowed`. */
const withLinks = (links: readonly MessageLink[]): AppChatViews => {
  const todo: ChatViews = todoChatViews.over([
    ScreenPresenter.of(TaskCardScreenDef, {
      render: (_view, kit) => kit.message('Карточка', [], links),
    }),
  ]);
  return AppChatViews.of(ExampleWindowedUiAppDef, [todo]);
};

/** Строки CH-01 о карточке задачи. */
const aboutCard = (lines: readonly string[]) =>
  lines.filter((line) => line.includes(`: экран ${CARD}, пример `));

const SHORT: MessageLink = { label: 'Войти', url: 'https://example.org/join' };

describe('CH-01: кнопка-ссылка экрана', () => {
  test('ссылка в лимитах — строк о карточке нет', () => {
    expect(aboutCard(limits.check(withLinks([SHORT]), EDITING))).toEqual([]);
  });

  test('подпись ссылки длиннее options.label — строка с номерами сообщения и ссылки, длиной и пределом', () => {
    const views = withLinks([
      SHORT,
      { label: 'Вход в закрытую группу', url: SHORT.url },
    ]);

    const lines = aboutCard(
      limits.check(
        views,
        tight({
          options: { ...EDITING.options, label: { max: 10, unit: 'grapheme' } },
        }),
      ),
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatch(
        /^CH-01: приложение exampleWindowed: экран exampleUi\/todo\/taskCard, пример (open|done): сообщение 1, ссылка 2: длиннее лимита \(22 из 10 grapheme\)$/,
      );
    }
  });

  test('адрес длиннее links.url — строка с длиной в байтах и пределом', () => {
    const url = `https://example.org/${'я'.repeat(10)}`;

    const lines = aboutCard(
      limits.check(
        withLinks([{ label: 'Войти', url }]),
        tight({ links: { url: 30 } }),
      ),
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).toMatch(
        /^CH-01: приложение exampleWindowed: экран exampleUi\/todo\/taskCard, пример (open|done): сообщение 1, ссылка 1: длиннее лимита \(40 из 30 utf8\)$/,
      );
    }
  });

  test('адрес ровно на пределе — строк нет', () => {
    const url = `https://example.org/${'a'.repeat(10)}`;

    expect(
      aboutCard(
        limits.check(
          withLinks([{ label: 'Войти', url }]),
          tight({ links: { url: url.length } }),
        ),
      ),
    ).toEqual([]);
  });

  test('ссылок больше options.max — не нарушение: число вариантов раскладывает беседа', () => {
    const many = [1, 2, 3].map((n) => ({
      label: `Ссылка ${n}`,
      url: `https://example.org/${n}`,
    }));

    expect(
      aboutCard(
        limits.check(
          withLinks(many),
          tight({ options: { ...EDITING.options, max: 1 } }),
        ),
      ),
    ).toEqual([]);
  });

  test('мессенджер без links: адрес не меряется, ссылка — часть текста', () => {
    const { links, ...bare } = EDITING;
    const url = `https://example.org/${'a'.repeat(1000)}`;

    expect(
      aboutCard(
        limits.check(withLinks([{ label: 'Войти', url }]), {
          ...bare,
          name: 'memory-bare',
        }),
      ),
    ).toEqual([]);
  });

  test('текст нарушения не содержит подписи и адреса ссылки (ERR-07)', () => {
    const views = withLinks([
      {
        label: `zqlabel ${'д'.repeat(30)}`,
        url: `https://example.org/zqurl-${'a'.repeat(30)}`,
      },
    ]);

    const lines = aboutCard(
      limits.check(
        views,
        tight({
          options: { ...EDITING.options, label: { max: 5, unit: 'grapheme' } },
          links: { url: 10 },
        }),
      ),
    );

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain('zqlabel');
      expect(line).not.toContain('zqurl');
      expect(line).not.toContain('example.org');
    }
  });
});
