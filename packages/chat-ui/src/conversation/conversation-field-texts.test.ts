import { describe, expect, test } from 'bun:test';
import { type DomainError, F, ok, type Result } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  fieldShow,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import type { ConversationSignal } from './conversation.types';

// Вопрос поля входа в беседе показывает не только подпись: после строки
// «Введи: <подпись>» («Выбери: …» у выбора) идут строки подсказки,
// «Пример: …» и «Пределы: …» (`FieldInput.limitsText`) — по строке на часть,
// пустые части опускаются. Замечание отвергнутого входа стоит перед вопросом
// через пустую строку. Приведение числа — «3» уходит в вход числом.

const HintedScreenDef = ScreenDef.define({
  name: 'hinted',
  label: 'Подсказки',
  description: 'Действия с полями разного вида.',
  reads: [],
  data: v.object({}),
  actions: {
    jump: {
      label: 'К части',
      description: 'Поле со всеми частями описания.',
      input: v.object({
        part: F.meaning(
          v.pipe(
            v.number('Введи номер части'),
            v.integer(),
            v.minValue(1, 'Части начинаются с первой'),
            v.maxValue(99, 'Не больше 99'),
            v.title('Часть'),
            v.examples([2]),
            fieldShow({ example: true }),
            v.description('Номер части'),
          ),
          { hint: 'Номер части списка, с первой' },
        ),
      }),
    },
    name: {
      label: 'Название',
      description: 'Поле с одной подсказкой.',
      input: v.object({
        title: F.meaning(
          v.pipe(
            v.string(),
            v.title('Название задачи'),
            v.description('Название'),
          ),
          { hint: 'Коротко: что нужно сделать' },
        ),
      }),
    },
    tag: {
      label: 'Метка',
      description: 'Поле только с пределами длины.',
      input: v.object({
        tag: v.pipe(
          v.string(),
          v.minLength(2),
          v.maxLength(8),
          v.title('Метка'),
          v.description('Метка'),
        ),
      }),
    },
    code: {
      label: 'Код',
      description: 'Поле только с примером.',
      input: v.object({
        code: v.pipe(
          v.string(),
          v.title('Код'),
          v.examples(['AB-1']),
          fieldShow({ example: true }),
          v.description('Код'),
        ),
      }),
    },
    level: {
      label: 'Уровень',
      description: 'Выбор с подсказкой.',
      input: v.object({
        level: F.meaning(
          v.pipe(
            v.picklist(['low', 'high']),
            v.title('Уровень'),
            v.description('Уровень'),
          ),
          { hint: 'Насколько важно' },
        ),
      }),
    },
    flag: {
      label: 'Срочность',
      description: 'Булево с подсказкой.',
      input: v.object({
        urgent: F.meaning(
          v.pipe(v.boolean(), v.title('Срочно'), v.description('Срочность')),
          { hint: 'Срочно ли это' },
        ),
      }),
    },
    plain: {
      label: 'Заметка',
      description: 'Поле без подсказки.',
      input: v.object({
        note: v.pipe(v.string(), v.title('Заметка'), v.description('Заметка')),
      }),
    },
    memo: {
      label: 'Памятка',
      description: 'Необязательное поле.',
      input: v.object({
        memo: v.optional(
          v.pipe(v.string(), v.title('Памятка'), v.description('Памятка')),
        ),
      }),
    },
    days: {
      label: 'Дни',
      description: 'Набор вариантов.',
      input: v.object({
        days: v.pipe(
          v.array(v.picklist(['mon', 'tue'])),
          v.minLength(1),
          v.title('Дни'),
          v.description('Дни'),
        ),
      }),
    },
    ask: {
      label: 'Вопрос',
      description: 'Подпись скрыта: вопрос — подсказкой.',
      input: v.object({
        name: F.meaning(
          v.pipe(
            v.string(),
            v.title('Имя'),
            v.description('Имя'),
            fieldShow({ label: false }),
          ),
          { hint: 'Как тебя зовут?' },
        ),
      }),
    },
  },
});

const HintUiModuleDef = UiModuleDef.define({
  name: 'hint',
  label: 'Подсказки',
  description: 'Один экран.',
  screens: [HintedScreenDef],
  stories: [],
});

const HintSetDef = UiSetDef.define({
  name: 'hintUi',
  label: 'Набор подсказок',
  description: 'Локальный экран подсказок полей.',
  app: ExampleAppDef,
  modules: [HintUiModuleDef],
});

const HintAppDef = UiAppDef.define({
  name: 'hintDialog',
  label: 'Подсказки',
  description: 'Приложение UI экрана подсказок.',
  set: HintSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Подсказки',
      description: 'Экран с полями.',
      address: HintedScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(HintSetDef, [
  ChatViews.of(HintUiModuleDef, [
    ScreenPresenter.for(HintedScreenDef, () => 'Подсказки'),
  ]),
]);

class HintedCode extends ScreenCode<typeof HintedScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof HintedScreenDef>> = {
    jump: { done: ({ input }) => this.take(input) },
    name: { done: ({ input }) => this.take(input) },
    tag: { done: ({ input }) => this.take(input) },
    code: { done: ({ input }) => this.take(input) },
    level: { done: ({ input }) => this.take(input) },
    flag: { done: ({ input }) => this.take(input) },
    plain: { done: ({ input }) => this.take(input) },
    memo: { done: ({ input }) => this.take(input) },
    days: { done: ({ input }) => this.take(input) },
    ask: { done: ({ input }) => this.take(input) },
  };

  constructor(private readonly inputs: unknown[]) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  private take(input: unknown) {
    this.inputs.push(input);
    return HintedScreenDef.at({});
  }
}

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Беседа на локальном экране: сигналы, мессенджер и собранные входы. */
const scene = () => {
  const inputs: unknown[] = [];
  const messenger = MemoryMessenger.editing();
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(
    AppCodeLoaders.ofSet(HintSetDef, [
      CodeLoaders.of(HintUiModuleDef, [
        CodeLoader.screen(HintedScreenDef, async () => new HintedCode(inputs)),
      ]),
    ]),
  );
  let requests = 0;
  let epochs = 0;
  let ids = 0;
  const conversation = new Conversation({
    app: HintAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger,
    logger,
    peer: 'peer-a',
    person: testUuid(1),
    home: 'start',
    epochs: () => {
      epochs += 1;
      return `ep${String(epochs).padStart(3, '0')}`;
    },
  });
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: 'peer-a', sender: 'sender-a' };
  };
  const shown = (): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown => entry.op === 'sent' || entry.op === 'edited',
    );
  const refOf = (label: string): string => {
    for (const entry of [...shown()].reverse()) {
      const option = entry.message.options.find((o) => o.label === label);
      if (option !== undefined) return option.ref;
    }
    throw new Error(`нет варианта «${label}»`);
  };
  const send = (signal: ConversationSignal) => conversation.receive(signal);
  return {
    inputs,
    start: () => send({ ...head(), kind: 'enter', entry: 'start' }),
    press: (label: string) =>
      send({ ...head(), kind: 'press', ref: refOf(label), press: `p-${ids}` }),
    text: (text: string) => send({ ...head(), kind: 'text', text }),
    last: () => {
      const entry = shown().at(-1);
      if (entry === undefined) throw new Error('сообщений нет');
      return entry;
    },
  };
};

/** Текст вопроса, который беседа задала после нажатия действия `label`. */
const asked = async (label: string): Promise<string> => {
  const s = scene();
  await s.start();
  await s.press(label);
  return PlainText.of(s.last().message.text);
};

describe('Беседа — вопрос поля с подсказкой', () => {
  // Абзацы вопроса единственного поля (D-UI-160): «Введи: …», подсказка,
  // затем пример и пределы строками.
  test('все части: подпись, подсказка, пример и пределы — абзацами', async () => {
    expect(await asked('К части')).toBe(
      [
        'Введи: Часть',
        '',
        'Номер части списка, с первой',
        '',
        'Пример: 2',
        'Пределы: от 1 до 99, целое',
      ].join('\n'),
    );
  });

  test('только подсказка: два абзаца, примера и пределов нет', async () => {
    expect(await asked('Название')).toBe(
      'Введи: Название задачи\n\nКоротко: что нужно сделать',
    );
  });

  test('только пределы длины: «Пределы: …» абзацем, без подсказки и примера', async () => {
    expect(await asked('Метка')).toBe(
      'Введи: Метка\n\nПределы: от 2 до 8 символов',
    );
  });

  test('только пример: «Пример: …» абзацем, без подсказки и пределов', async () => {
    expect(await asked('Код')).toBe('Введи: Код\n\nПример: AB-1');
  });

  test('без подсказки, примера и пределов — как прежде: одна строка', async () => {
    expect(await asked('Заметка')).toBe('Введи: Заметка');
  });

  test('подпись скрыта: вопрос — подсказкой, без «Введи: …»', async () => {
    expect(await asked('Вопрос')).toBe('Как тебя зовут?');
  });
  test('выбор: «Выбери: …» и подсказка; варианты — кнопками', async () => {
    const s = scene();
    await s.start();
    await s.press('Уровень');

    const entry = s.last();

    expect(PlainText.of(entry.message.text)).toBe(
      'Выбери: Уровень\n\nНасколько важно',
    );
    expect(entry.message.options.map((o) => o.label)).toContain('low');
  });

  test('булево: «Выбери: …» с подсказкой, кнопки «Да» и «Нет»', async () => {
    const s = scene();
    await s.start();
    await s.press('Срочность');

    const entry = s.last();

    expect(PlainText.of(entry.message.text)).toBe(
      'Выбери: Срочно\n\nСрочно ли это',
    );
    expect(entry.message.options.map((o) => o.label)).toEqual(
      expect.arrayContaining(['Да', 'Нет']),
    );
  });

  test('отвергнутый ввод: замечание схемы, пустая строка, затем вопрос с подсказкой', async () => {
    const s = scene();
    await s.start();
    await s.press('К части');

    await s.text('abc');

    expect(PlainText.of(s.last().message.text)).toBe(
      [
        'Введи номер части',
        '',
        'Введи: Часть',
        '',
        'Номер части списка, с первой',
        '',
        'Пример: 2',
        'Пределы: от 1 до 99, целое',
      ].join('\n'),
    );
    expect(s.inputs).toEqual([]);
  });

  test('число из текста: «2» уходит в вход числом, не строкой', async () => {
    const s = scene();
    await s.start();
    await s.press('К части');

    await s.text('2');

    expect(s.inputs).toEqual([{ part: 2 }]);
  });

  test('число вне предела: «0» — замечание схемы её текстом, вход не ушёл', async () => {
    const s = scene();
    await s.start();
    await s.press('К части');

    await s.text('0');

    expect(PlainText.of(s.last().message.text)).toStartWith(
      'Части начинаются с первой\n\nВведи: Часть',
    );
    expect(s.inputs).toEqual([]);
  });
});

describe('Беседа — кнопки вопроса единственного поля (D-UI-160)', () => {
  /** Подписи кнопок вопроса после нажатия действия `label`. */
  const buttons = async (label: string): Promise<readonly string[]> => {
    const s = scene();
    await s.start();
    await s.press(label);
    return s.last().message.options.map((option) => option.label);
  };

  test('обязательный текст: только «Отмена» — ответ уходит вводом', async () => {
    expect(await buttons('Заметка')).toEqual([WIZARD_TEXTS.cancel]);
  });

  test('одиночный выбор: варианты и «Отмена», без «След.»', async () => {
    expect(await buttons('Уровень')).toEqual([
      'low',
      'high',
      WIZARD_TEXTS.cancel,
    ]);
  });

  test('необязательное поле: «След.» — пропустить пустым', async () => {
    expect(await buttons('Памятка')).toEqual([
      WIZARD_TEXTS.next,
      WIZARD_TEXTS.cancel,
    ]);
  });

  test('набор: «След.» подтверждает отмеченное (пока пусто — отключена)', async () => {
    const shown = await buttons('Дни');

    expect(shown).toContain(WIZARD_TEXTS.cancel);
    expect(shown.some((label) => label.endsWith(WIZARD_TEXTS.next))).toBe(true);
  });
});
