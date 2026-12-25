import { describe, expect, test } from 'bun:test';
import type { AnyScreenDef } from 'dmg-ui';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import { PRODUCT_HELP_TEXTS } from '../../testing/help-texts.fixture';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { HELP_CARD_TEXTS } from './conversation.const';
import { HelpDeck } from './help-deck';
import type { HelpTexts } from './help-deck.types';

// Карточка платформы: строка о вводе — только если приложение спрашивает ввод
// мастером, о командах — если у мессенджера есть их слова; тексты продукта
// заменяют тексты пакета целиком. Счёт — когда карточек больше одной. Карточки
// модулей проверяют `help-cards.test.ts` и `conversation-help.test.ts`.

const T = HELP_CARD_TEXTS;
const PLAIN = MemoryMessenger.editing().capabilities;
const COMMANDED: MessengerCapabilities = {
  ...PLAIN,
  commands: { help: '/help', cancel: '/cancel', back: '/back', link: '/link' },
};
const INPUT = `Прошу что-то ввести — ответь сообщением. «${WIZARD_TEXTS.cancel}» — бросить ввод.`;

const plain = () =>
  UiScene.screen('hub', {
    actions: { go: { label: 'Дальше', description: 'Без поля.' } },
  });
const withField = () =>
  UiScene.screen('desk', {
    actions: {
      fill: {
        label: 'Заполнить',
        description: 'С полем.',
        input: v.object({ title: v.string() }),
      },
    },
  });
const withLocalField = () =>
  UiScene.screen('note', {
    locals: {
      jot: {
        label: 'Записать',
        description: 'С полем.',
        input: v.object({ text: v.string() }),
      },
    },
  });
/** Выбор строки: поле есть, ввода мастером нет. */
const withRows = () =>
  UiScene.screen('zone', {
    data: v.object({
      items: v.array(v.object({ id: v.string(), title: v.string() })),
    }),
    actions: {
      pick: {
        label: 'Выбрать',
        description: 'Выбор строки.',
        input: v.object({ id: v.string() }),
        row: { list: 'items', key: 'id', label: 'title' },
      },
    },
  });

const deckOf = (
  screen: AnyScreenDef,
  capabilities = PLAIN,
  texts?: HelpTexts,
) => {
  const { app } = new UiScene({
    screens: [screen],
    stories: [UiScene.story('work', [screen])],
  });
  return HelpDeck.of({
    app,
    capabilities,
    ...(texts === undefined ? {} : { texts }),
  });
};

describe('HelpDeck: карточка платформы', () => {
  test.each([
    ['экран без ввода', plain, PLAIN, [T.buttons]],
    ['поле действия', withField, PLAIN, [T.buttons, INPUT]],
    ['поле локального действия', withLocalField, PLAIN, [T.buttons, INPUT]],
    ['только выбор строки', withRows, PLAIN, [T.buttons]],
    ['команды без ввода', plain, COMMANDED, [T.buttons, '/help — помощь.']],
    [
      'команды и ввод',
      withField,
      COMMANDED,
      [T.buttons, INPUT, '/help — помощь, /cancel — бросить ввод.'],
    ],
  ])('%s', (_, screen, capabilities, lines) => {
    expect(deckOf(screen(), capabilities).platform).toEqual({
      key: 'platform',
      label: T.label,
      text: lines.join('\n'),
    });
  });

  test('тексты продукта — вместо текстов пакета', () => {
    const { platform } = deckOf(withField(), COMMANDED, PRODUCT_HELP_TEXTS);

    expect(platform.label).toBe(PRODUCT_HELP_TEXTS.label);
    expect(platform.text.split('\n')).toEqual([
      PRODUCT_HELP_TEXTS.buttons,
      `Когда спрашиваю — пиши ответ. Передумал — «${WIZARD_TEXTS.cancel}».`,
      'Подсказка: /help, бросить: /cancel',
    ]);
  });
});

describe('HelpDeck: показ', () => {
  test('карточка одна — без счёта; больше — «· 1 из 2»', () => {
    const { platform } = deckOf(plain());

    expect(HelpDeck.text(platform, 1, 1)).toBe(`${T.label}\n\n${T.buttons}`);
    expect(HelpDeck.text(platform, 1, 2)).toStartWith(`${T.label} · 1 из 2\n`);
  });

  test('длина карточки: ровно предел — годится, длиннее — бросок с ключом', () => {
    const deck = deckOf(plain());
    const { length } = HelpDeck.text(deck.platform, 1, 1);
    const limited = (max: number): MessengerCapabilities => ({
      ...PLAIN,
      textWithOptions: { max, unit: 'utf16' },
    });

    expect(() => deck.assertFits('Кто', limited(length))).not.toThrow();
    expect(() => deck.assertFits('Кто', limited(length - 1))).toThrow(
      /^Кто: карточки справки длиннее .*platform/,
    );
  });
});

describe('HelpTexts: tsc ловит расхождение с пакетом', () => {
  test('каждое расхождение — ошибка типа', () => {
    const P = PRODUCT_HELP_TEXTS;
    const { input: _, ...noInput } = P;
    const good: HelpTexts = P;
    // @ts-expect-error нет строки
    const noLine: HelpTexts = noInput;
    // @ts-expect-error чужая ревизия
    const foreign: HelpTexts = { ...P, revision: 2 };
    // @ts-expect-error лишняя строка: её нет у пакета
    const extra: HelpTexts = { ...P, gone: 'Снятая строка.' };
    // @ts-expect-error шаблон без слота {cancel}
    const noSlot: HelpTexts = { ...P, input: 'Пиши ответ.' };
    // @ts-expect-error тексты пакета — без ревизии
    const whole: HelpTexts = T;

    expect([good, noLine, foreign, extra, noSlot, whole]).toHaveLength(6);
  });
});
