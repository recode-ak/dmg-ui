import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  err,
  F,
  ok,
  type Result,
} from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type FieldChoices,
  type FieldValues,
  FORM_TEXTS,
  fieldSkip,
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
import { LimitedMessenger } from '../messenger/limited-messenger';
import { AppChatViews } from '../view/app-chat-views';
import { ChatViews } from '../view/chat-views';
import { ScreenPresenter } from '../view/screen-presenter';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type {
  ConversationSignal,
  ConversationSnapshot,
} from './conversation.types';
import { ConversationSnapshotSchema } from './conversation-snapshot';

// Сбор входа беседы мастером (D-UI-136) сверх того, что проверяют тесты
// фасада диалога: варианты сверх лимита мессенджера (номера в тексте шага),
// выбор номером, кнопки пройденного шага, текст и вложение на шаге и итоге,
// отмена с подтверждением, черновик в снимке и текст замечания только в
// беседе автора. Беседа — на исполнителе с заглушками и локальных Def;
// мессенджер — за стражем лимитов, как у узла бесед, лог стража и беседы —
// один. Подписи кнопок мастера — `WIZARD_TEXTS`, отключённых — с `🚫`.

const A = testUuid(1);
const B = testUuid(2);
const PEER_A = 'peer-a';
const PEER_B = 'peer-b';

const KINDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;
const KIND_LABELS = [
  'Первый',
  'Второй',
  'Третий',
  'Четвёртый',
  'Пятый',
  'Шестой',
  'Седьмой',
] as const;
const SIZES = ['s', 'm', 'l', 'x'] as const;
const SIZE_LABELS = ['Малый', 'Средний', 'Большой', 'Огромный'] as const;

/**
 * Форма: обязательное поле с семью вариантами, необязательное с четырьмя и
 * необязательный текст; длинную заметку схема отвергает замечанием, которое
 * повторяет введённое.
 */
const FormScreenDef = ScreenDef.define({
  name: 'form',
  label: 'Форма',
  description: 'Действие с тремя полями входа.',
  reads: [],
  data: v.object({}),
  actions: {
    send: {
      label: 'Отправить',
      description: 'Собирает три поля и остаётся на экране.',
      input: v.object({
        kind: v.pipe(v.picklist(KINDS), v.description('Вид')),
        size: v.optional(v.pipe(v.picklist(SIZES), v.description('Размер'))),
        note: v.optional(
          v.pipe(
            v.string(),
            v.maxLength(8, (issue) => `Не длиннее 8 знаков: ${issue.input}`),
            v.description('Заметка'),
          ),
        ),
      }),
    },
  },
});

/** Меню: пять действий без полей — больше, чем помещается на `windowed`. */
const MenuScreenDef = ScreenDef.define({
  name: 'menu',
  label: 'Меню',
  description: 'Пять действий без полей.',
  reads: [],
  data: v.object({}),
  actions: {
    one: { label: 'Пункт 1', description: 'Первый пункт.' },
    two: { label: 'Пункт 2', description: 'Второй пункт.' },
    three: { label: 'Пункт 3', description: 'Третий пункт.' },
    four: { label: 'Пункт 4', description: 'Четвёртый пункт.' },
    five: { label: 'Пункт 5', description: 'Пятый пункт.' },
  },
});

/**
 * Срок: основное действие с двумя текстовыми полями (длинное значение схема
 * отвергает замечанием) и действие без полей — экран, на котором человек
 * вводит свой срок сообщением (R-45).
 */
const TermScreenDef = ScreenDef.define({
  name: 'term',
  label: 'Срок',
  description: 'Свой срок сообщением или готовый вариант.',
  reads: [],
  primary: 'write',
  data: v.object({}),
  actions: {
    write: {
      label: 'Свой срок',
      description: 'Срок и причина сообщением.',
      input: v.object({
        term: v.pipe(
          v.string(),
          v.maxLength(5, 'Срок — не длиннее 5 знаков'),
          v.description('Срок'),
        ),
        why: v.pipe(
          v.string(),
          v.maxLength(3, 'Причина — не длиннее 3 знаков'),
          v.description('Причина'),
        ),
      }),
    },
    week: { label: 'Через неделю', description: 'Срок — неделя.' },
    memo: {
      label: 'Памятка',
      description: 'Второе действие с вводом: его черновик ждёт рядом.',
      input: v.object({
        head: v.pipe(v.string(), v.description('Заголовок')),
        body: v.pipe(v.string(), v.description('Текст')),
      }),
    },
  },
});

/** Напоминание: основное действие с одним полем — случай R-45 как он есть. */
const RemindScreenDef = ScreenDef.define({
  name: 'remind',
  label: 'Напоминание',
  description: 'Свой срок напоминания одним сообщением.',
  reads: [],
  primary: 'write',
  data: v.object({}),
  actions: {
    write: {
      label: 'Свой срок',
      description: 'Срок сообщением.',
      input: v.object({
        term: v.pipe(
          v.string(),
          v.maxLength(5, 'Срок — не длиннее 5 знаков'),
          v.description('Срок'),
        ),
      }),
    },
    off: { label: 'Не напоминать', description: 'Напоминаний нет.' },
  },
});

const REPORT_CONFIRM = {
  label: 'Задача выполнена?',
  description: 'Она закроется.',
};

const WEEK = ['mon', 'tue', 'wed', 'thu'] as const;

/**
 * Отчёт: действия с единственным полем — что в нём лежит, человек видит до
 * отправки: необязательное с подписью пропуска и без, секрет, значение из
 * кода экрана, набор; «Пара» — два поля, там всё показывает «Итог».
 */
const ReportScreenDef = ScreenDef.define({
  name: 'report',
  label: 'Отчёт',
  description: 'Действия с одним полем входа.',
  reads: [],
  data: v.object({}),
  actions: {
    note: {
      label: 'Отчитаться',
      description: 'Необязательный текст с подписью пропуска.',
      input: v.object({
        report: v.optional(
          v.pipe(v.string(), v.title('Отчёт'), fieldSkip('Без отчёта')),
        ),
      }),
      confirm: REPORT_CONFIRM,
    },
    sign: {
      label: 'Подписать',
      description: 'Необязательный текст без подписи пропуска.',
      input: v.object({
        sign: v.optional(v.pipe(v.string(), v.title('Подпись'))),
      }),
      confirm: REPORT_CONFIRM,
    },
    unlock: {
      label: 'Открыть',
      description: 'Секрет.',
      input: v.object({ code: v.pipe(F.secret(v.string()), v.title('Код')) }),
      confirm: REPORT_CONFIRM,
    },
    name: {
      label: 'Назвать',
      description: 'Значение из кода экрана.',
      input: v.object({
        name: v.pipe(
          v.string(),
          v.maxLength(200, 'Не длиннее 200 знаков'),
          v.title('Название'),
        ),
      }),
      confirm: REPORT_CONFIRM,
    },
    keep: {
      label: 'Сохранить',
      description: 'Значение из кода экрана, вызов сервера.',
      input: v.object({ name: v.pipe(v.string(), v.title('Название')) }),
      uc: CompleteTaskUcDef,
    },
    days: {
      label: 'Дни',
      description: 'Набор.',
      input: v.object({
        days: v.pipe(v.array(v.picklist(WEEK)), v.title('Дни')),
      }),
    },
    pair: {
      label: 'Пара',
      description: 'Два поля.',
      input: v.object({
        first: v.pipe(v.string(), v.title('Первое')),
        second: v.pipe(v.string(), v.title('Второе')),
      }),
      confirm: REPORT_CONFIRM,
    },
  },
});

/** Что дошло до кода экранов: собранные входы формы и нажатые пункты меню. */
type Calls = {
  readonly inputs: unknown[];
  readonly pressed: string[];
};

class FormCode extends ScreenCode<typeof FormScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof FormScreenDef>> = {
    send: {
      done: ({ input }) => {
        this.calls.inputs.push(input);
        return FormScreenDef.at({});
      },
    },
  };

  constructor(private readonly calls: Calls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override choices(name: string): FieldChoices {
    if (name !== 'send') return {};
    return {
      kind: KINDS.map((value, i) => ({ value, label: KIND_LABELS[i] ?? '' })),
      size: SIZES.map((value, i) => ({ value, label: SIZE_LABELS[i] ?? '' })),
    };
  }
}

class MenuCode extends ScreenCode<typeof MenuScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof MenuScreenDef>> = {
    one: { done: () => this.stay('one') },
    two: { done: () => this.stay('two') },
    three: { done: () => this.stay('three') },
    four: { done: () => this.stay('four') },
    five: { done: () => this.stay('five') },
  };

  constructor(private readonly calls: Calls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  private stay(name: string) {
    this.calls.pressed.push(name);
    return MenuScreenDef.at({});
  }
}

class TermCode extends ScreenCode<typeof TermScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof TermScreenDef>> = {
    write: {
      done: ({ input }) => {
        this.calls.inputs.push(input);
        return TermScreenDef.at({});
      },
    },
    week: {
      done: () => {
        this.calls.pressed.push('week');
        return TermScreenDef.at({});
      },
    },
    memo: {
      done: ({ input }) => {
        this.calls.inputs.push(input);
        return TermScreenDef.at({});
      },
    },
  };

  constructor(private readonly calls: Calls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class RemindCode extends ScreenCode<typeof RemindScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof RemindScreenDef>> = {
    write: {
      done: ({ input }) => {
        this.calls.inputs.push(input);
        return RemindScreenDef.at({});
      },
    },
    off: {
      done: () => {
        this.calls.pressed.push('off');
        return RemindScreenDef.at({});
      },
    },
  };

  constructor(private readonly calls: Calls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }
}

class ReportCode extends ScreenCode<typeof ReportScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof ReportScreenDef>> = {
    note: { done: ({ input }) => this.take(input) },
    sign: { done: ({ input }) => this.take(input) },
    unlock: { done: ({ input }) => this.take(input) },
    name: { done: ({ input }) => this.take(input) },
    keep: {
      command: () => ({ taskId: A }),
      done: ({ input }) => this.take(input),
    },
    days: { done: ({ input }) => this.take(input) },
    pair: { done: ({ input }) => this.take(input) },
  };

  constructor(private readonly calls: Calls) {
    super();
  }

  override async load(): Promise<Result<Record<string, never>, DomainError>> {
    return ok({});
  }

  override choices(name: string): FieldChoices {
    return name === 'days'
      ? { days: WEEK.map((value) => ({ value, label: value.toUpperCase() })) }
      : {};
  }

  override defaults(name: string): FieldValues {
    return name === 'name' || name === 'keep' ? { name: 'Старое имя' } : {};
  }

  private take(input: unknown) {
    this.calls.inputs.push(input);
    return ReportScreenDef.at({});
  }
}

const InputUiModuleDef = UiModuleDef.define({
  name: 'input',
  label: 'Сбор входа',
  description: 'Форма и меню.',
  screens: [
    FormScreenDef,
    MenuScreenDef,
    TermScreenDef,
    RemindScreenDef,
    ReportScreenDef,
  ],
  stories: [],
});

const InputSetDef = UiSetDef.define({
  name: 'inputUi',
  label: 'Набор сбора входа',
  description: 'Локальные экраны сбора входа беседы.',
  app: ExampleAppDef,
  modules: [InputUiModuleDef],
});

const InputAppDef = UiAppDef.define({
  name: 'inputDialog',
  label: 'Сбор входа',
  description: 'Приложение UI локальных экранов сбора входа.',
  set: InputSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    report: {
      label: 'Отчёт',
      description: 'Действия с одним полем.',
      address: ReportScreenDef.at({}),
    },
    start: {
      label: 'Форма',
      description: 'Форма с тремя полями.',
      address: FormScreenDef.at({}),
    },
    menu: {
      label: 'Меню',
      description: 'Пять действий.',
      address: MenuScreenDef.at({}),
    },
    term: {
      label: 'Срок',
      description: 'Свой срок сообщением.',
      address: TermScreenDef.at({}),
      text: true,
    },
    remind: {
      label: 'Напоминание',
      description: 'Свой срок напоминания.',
      address: RemindScreenDef.at({}),
    },
  },
});

const views = AppChatViews.ofSet(InputSetDef, [
  ChatViews.of(InputUiModuleDef, [
    ScreenPresenter.for(FormScreenDef, () => 'Форма'),
    ScreenPresenter.for(MenuScreenDef, () => 'Меню'),
    ScreenPresenter.for(TermScreenDef, () => 'Срок'),
    ScreenPresenter.for(RemindScreenDef, () => 'Напоминание'),
    ScreenPresenter.for(ReportScreenDef, () => 'Отчёт'),
  ]),
]);

type ConversationOptions = {
  readonly messenger: MemoryMessenger;
  readonly peer?: string;
  readonly person?: string;
  readonly snapshot?: ConversationSnapshot;
};

/**
 * Мир теста: код экранов пишет в общий `calls`, лог, эпохи ссылок и id
 * сигналов — общие на все беседы и воплощения. Каждая беседа — на своём
 * исполнителе: новая беседа из снимка — «перезапуск».
 */
const worldOf = () => {
  const calls: Calls = { inputs: [], pressed: [] };
  const logger = new MemoryLogger();
  let requests = 0;
  let epochs = 0;
  let ids = 0;

  const conversationOf = (options: ConversationOptions) => {
    const peer = options.peer ?? PEER_A;
    const kit = new RuntimeKit(
      AppCodeLoaders.ofSet(InputSetDef, [
        CodeLoaders.of(InputUiModuleDef, [
          CodeLoader.screen(FormScreenDef, async () => new FormCode(calls)),
          CodeLoader.screen(MenuScreenDef, async () => new MenuCode(calls)),
          CodeLoader.screen(TermScreenDef, async () => new TermCode(calls)),
          CodeLoader.screen(RemindScreenDef, async () => new RemindCode(calls)),
          CodeLoader.screen(ReportScreenDef, async () => new ReportCode(calls)),
        ]),
      ]),
    );
    const conversation = new Conversation(
      {
        app: InputAppDef,
        runtime: kit.runtime,
        actions: kit.actions,
        contexts: { context: async () => testRenderContext },
        traces: new DialogTraces(() => {
          requests += 1;
          return `r-${requests}`;
        }),
        views,
        messenger: new LimitedMessenger({ port: options.messenger, logger }),
        logger,
        peer,
        person: options.person ?? A,
        home: 'start',
        epochs: () => {
          epochs += 1;
          return `ep${String(epochs).padStart(3, '0')}`;
        },
      },
      options.snapshot,
    );
    const head = () => {
      ids += 1;
      return { id: `s-${ids}`, peer, sender: `sender-${peer}` };
    };
    const signals = {
      enter: (entry: string, text?: string): ConversationSignal => ({
        ...head(),
        kind: 'enter',
        entry,
        ...(text === undefined ? {} : { text }),
      }),
      text: (text: string): ConversationSignal => ({
        ...head(),
        kind: 'text',
        text,
      }),
      press: (ref: string): ConversationSignal => ({
        ...head(),
        kind: 'press',
        ref,
        press: `p-${ids}`,
      }),
      cancel: (): ConversationSignal => ({ ...head(), kind: 'cancel' }),
      attachment: (): ConversationSignal => ({
        ...head(),
        kind: 'attachment',
        attachment: { kind: 'file', handle: 'h-1' },
      }),
    };
    return { conversation, signals, kit };
  };

  return { calls, logger, conversationOf };
};

type Sent = Extract<MessengerEntry, { op: 'sent' }>;

const sent = (messenger: MemoryMessenger, peer: string = PEER_A): Sent[] =>
  messenger.journal.filter(
    (entry): entry is Sent => entry.op === 'sent' && entry.peer === peer,
  );

const lastSent = (messenger: MemoryMessenger, peer: string = PEER_A): Sent => {
  const entry = sent(messenger, peer).at(-1);
  if (entry === undefined) throw new Error('сообщений нет');
  return entry;
};

/** Видимое содержимое: новое сообщение или правка на месте. */
type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Показы собеседника по порядку: новые сообщения и правки на месте. */
const visible = (messenger: MemoryMessenger, peer: string = PEER_A): Shown[] =>
  messenger.journal.filter(
    (entry): entry is Shown =>
      (entry.op === 'sent' || entry.op === 'edited') && entry.peer === peer,
  );

const text = (entry: Shown) => PlainText.of(entry.message.text);

const labels = (entry: Shown) => entry.message.options.map((o) => o.label);

/** Ссылка варианта `label` из самого свежего показа собеседника, где он есть. */
const refOf = (
  messenger: MemoryMessenger,
  label: string,
  peer: string = PEER_A,
): string => {
  for (const entry of [...visible(messenger, peer)].reverse()) {
    const option = entry.message.options.find((o) => o.label === label);
    if (option !== undefined) return option.ref;
  }
  throw new Error(`нет варианта «${label}»`);
};

const undelivered = (messenger: MemoryMessenger) =>
  messenger.journal.filter((entry) => entry.op === 'undelivered');

const errors = (logger: MemoryLogger) =>
  logger.records.filter((record) => record.level === 'error');

/** Кнопка отключена: подпись с пометкой `🚫` (D-UI-105). */
const off = (label: string) => `${VIEW_TEXTS.disabledMark} ${label}`;

const { prev, next, send, cancel } = WIZARD_TEXTS;

/** Тексты реакции беседы после записи `from`: ответы на нажатие и новые сообщения. */
const reactions = (messenger: MemoryMessenger, from: number): string[] =>
  messenger.journal.slice(from).flatMap((entry) => {
    if (entry.op === 'answered') {
      return entry.text === undefined ? [] : [entry.text];
    }
    return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
  });

/** Поле курсора черновика в снимке беседы или `итог`. */
const cursorOf = (conversation: Conversation): string | undefined => {
  const cursor = conversation.snapshot().draft?.cursor;
  if (cursor === undefined) return undefined;
  return cursor.kind === 'field' ? cursor.name : 'итог';
};

/** Последний показ собеседника: новое сообщение или правка на месте. */
const lastShown = (messenger: MemoryMessenger): Shown => {
  const entry = visible(messenger).at(-1);
  if (entry === undefined) throw new Error('показов нет');
  return entry;
};

const shownText = (messenger: MemoryMessenger): string =>
  text(lastShown(messenger));

describe('Conversation — варианты сверх лимита мессенджера', () => {
  test('windowed: семь вариантов поля — номерами в тексте шага, кнопки — только навигация, не больше трёх', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.windowed(() => 0);
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));

    const step = lastSent(messenger);

    expect(text(step)).toContain('Шаг 1/3: Вид');
    expect(text(step)).toEndWith(
      KIND_LABELS.map((label, i) => `${i + 1}. ${label}`).join('\n'),
    );
    expect(labels(step)).toEqual([off(prev), off(next), cancel]);
    for (const entry of sent(messenger)) {
      expect(entry.message.options.length).toBeLessThanOrEqual(3);
    }
    expect(undelivered(messenger)).toEqual([]);
    expect(errors(w.logger)).toEqual([]);
    expect(w.calls.inputs).toEqual([]);
  });

  test('выбор номером на windowed: «1» и «2» заполняют поля вариантами, итог уходит одним входом', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.windowed(() => 0);
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));

    await conversation.receive(signals.text('1'));
    const numbered = lastSent(messenger);
    await conversation.receive(signals.text('2'));
    await conversation.receive(signals.press(refOf(messenger, next)));
    const summary = lastSent(messenger);
    await conversation.receive(signals.press(refOf(messenger, send)));

    expect(text(numbered)).toContain('Шаг 2/3: Размер');
    expect(text(numbered)).toEndWith(
      '1. Малый\n2. Средний\n3. Большой\n4. Огромный',
    );
    expect(text(summary)).toContain('Вид: Первый');
    expect(text(summary)).toContain('Размер: Средний');
    expect(w.calls.inputs).toEqual([{ kind: 'a', size: 'm' }]);
    expect(errors(w.logger)).toEqual([]);
  });

  test('варианты экрана сверх лимита — листание; MessageFit ничего не отбрасывает (нет error в логе)', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.windowed(() => 0);
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('menu'));

    for (let turn = 0; turn < 3; turn += 1) {
      await conversation.receive(signals.press(refOf(messenger, 'Ещё')));
    }
    const pages = sent(messenger);
    await conversation.receive(signals.press(refOf(messenger, 'Пункт 5')));

    expect(pages.map(text)).toEqual(Array(4).fill('Меню'));
    expect(pages.map(labels)).toEqual([
      ['Пункт 1', 'Пункт 2', 'Ещё'],
      ['Пункт 3', 'Пункт 4', 'Ещё'],
      ['Пункт 5', 'Ещё'],
      ['Пункт 1', 'Пункт 2', 'Ещё'],
    ]);
    // Ссылка действия с прежней страницы того же показа — исполняется.
    expect(w.calls.pressed).toEqual(['five']);
    expect(errors(w.logger)).toEqual([]);
    expect(undelivered(messenger)).toEqual([]);
  });
});

describe('Conversation — шаги мастера: пройденные кнопки и текст', () => {
  test('кнопка варианта пройденного шага — «Этот шаг уже пройден…»: сообщение, курсор и значения не тронуты', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
    const first = refOf(messenger, 'Первый');
    await conversation.receive(signals.press(first));
    const draft = conversation.snapshot().draft;
    const journal = messenger.journal.length;

    await conversation.receive(signals.press(first));

    expect(reactions(messenger, journal)).toEqual([WIZARD_TEXTS.passed]);
    expect(messenger.journal.slice(journal).map((entry) => entry.op)).toEqual([
      'answered',
    ]);
    expect(conversation.snapshot().draft).toEqual(draft);
    expect(cursorOf(conversation)).toBe('size');
    expect(w.calls.inputs).toEqual([]);
  });

  test('текст на итоге — подсказка «Нажми «✅ Отправить»…», ничего не отправлено, итог остаётся', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
    await conversation.receive(signals.text('Первый'));
    await conversation.receive(signals.press(refOf(messenger, next)));
    await conversation.receive(signals.press(refOf(messenger, next)));
    const journal = messenger.journal.length;

    await conversation.receive(signals.text('привет'));

    expect(cursorOf(conversation)).toBe('итог');
    expect(reactions(messenger, journal)).toEqual([WIZARD_TEXTS.sendHint]);
    expect(labels(lastSent(messenger))).toEqual([]);
    expect(w.calls.inputs).toEqual([]);
  });

  test('вложение на шаге — заметка, поле ждёт', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));

    await conversation.receive(signals.attachment());
    const noted = lastSent(messenger);
    const waiting = cursorOf(conversation);
    await conversation.receive(signals.text('Второй'));

    expect(text(noted)).toBe('Вложения здесь не принимаются.');
    expect(labels(noted)).toEqual([]);
    expect(waiting).toBe('kind');
    expect(cursorOf(conversation)).toBe('size');
    expect(shownText(messenger)).toContain('Шаг 2/3: Размер');
    expect(w.calls.inputs).toEqual([]);
  });
});

describe('Conversation — отмена ввода', () => {
  test('пусто: «❌ Отмена» сразу — «Ввод отменён.» и вид экрана, мастера нет', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));

    await conversation.receive(signals.press(refOf(messenger, cancel)));
    const cancelled = lastShown(messenger);

    expect(text(cancelled)).toBe('Ввод отменён.\n\nФорма');
    expect(labels(cancelled)).toEqual(['Отправить']);
    expect(conversation.snapshot().draft).toBeUndefined();
  });

  test('пусто: сигнал /cancel — сразу, как кнопка', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));

    await conversation.receive(signals.cancel());

    expect(text(lastSent(messenger))).toBe('Ввод отменён.\n\nФорма');
    expect(conversation.snapshot().draft).toBeUndefined();
  });

  test.each([
    ['кнопка', 'press'],
    ['сигнал /cancel', 'signal'],
  ] as const)(
    'введено (%s): подтверждение «Введённое пропадёт. Отменить ввод?», мастер жив',
    async (_, via) => {
      const w = worldOf();
      const messenger = MemoryMessenger.editing();
      const { conversation, signals } = w.conversationOf({ messenger });
      await conversation.receive(signals.enter('start'));
      await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
      await conversation.receive(signals.press(refOf(messenger, 'Первый')));
      const draft = conversation.snapshot().draft;

      await conversation.receive(
        via === 'press'
          ? signals.press(refOf(messenger, cancel))
          : signals.cancel(),
      );
      const confirm = lastShown(messenger);

      expect(text(confirm)).toBe(WIZARD_TEXTS.cancelConfirm);
      expect(labels(confirm)).toEqual([
        WIZARD_TEXTS.cancelYes,
        WIZARD_TEXTS.resume,
      ]);
      expect(confirm.message.options[0]?.accent).toBe('danger');
      expect(conversation.snapshot().draft).toEqual(draft);
      expect(w.calls.inputs).toEqual([]);
    },
  );

  test('«Отменить» — «Ввод отменён.» и вид; ссылка прежнего шага — «Действие сейчас недоступно»', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
    await conversation.receive(signals.press(refOf(messenger, 'Первый')));
    const small = refOf(messenger, 'Малый');
    await conversation.receive(signals.cancel());

    await conversation.receive(
      signals.press(refOf(messenger, WIZARD_TEXTS.cancelYes)),
    );
    const cancelled = lastShown(messenger);
    const journal = messenger.journal.length;
    await conversation.receive(signals.press(small));

    expect(text(cancelled)).toBe('Ввод отменён.\n\nФорма');
    expect(labels(cancelled)).toEqual(['Отправить']);
    expect(conversation.snapshot().draft).toBeUndefined();
    // Реакция на нажатие у мессенджера с ответом — текст ответа, без сообщения.
    expect(messenger.journal.slice(journal)).toEqual([
      {
        op: 'answered',
        peer: PEER_A,
        press: expect.any(String),
        text: 'Действие сейчас недоступно.',
      },
    ]);
    expect(w.calls.inputs).toEqual([]);
  });

  test('«Продолжить ввод» — тот же шаг, введённое цело', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
    await conversation.receive(signals.press(refOf(messenger, 'Первый')));
    const step = shownText(messenger);
    await conversation.receive(signals.cancel());

    await conversation.receive(
      signals.press(refOf(messenger, WIZARD_TEXTS.resume)),
    );

    expect(shownText(messenger)).toBe(step);
    expect(cursorOf(conversation)).toBe('size');
    expect(w.calls.inputs).toEqual([]);
  });

  test('текст при подтверждении отвечает на шаг, как «Продолжить»', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('start'));
    await conversation.receive(signals.press(refOf(messenger, 'Отправить')));
    await conversation.receive(signals.press(refOf(messenger, 'Первый')));
    await conversation.receive(signals.cancel());

    await conversation.receive(signals.text('Малый'));

    expect(shownText(messenger)).toContain('Шаг 3/3: Заметка');
    expect(cursorOf(conversation)).toBe('note');
    expect(w.calls.inputs).toEqual([]);
  });
});

describe('Conversation — черновик входа', () => {
  test('черновик переживает перезапуск: следующее поле, вход собран один раз', async () => {
    const w = worldOf();
    const before = MemoryMessenger.editing();
    const first = w.conversationOf({ messenger: before });
    await first.conversation.receive(first.signals.enter('start'));
    await first.conversation.receive(
      first.signals.press(refOf(before, 'Отправить')),
    );
    await first.conversation.receive(
      first.signals.press(refOf(before, 'Второй')),
    );
    const small = refOf(before, 'Малый');
    const saved = v.parse(
      ConversationSnapshotSchema,
      JSON.parse(JSON.stringify(first.conversation.snapshot())),
    );
    first.conversation.close();

    const after = MemoryMessenger.editing();
    const second = w.conversationOf({ messenger: after, snapshot: saved });
    await second.conversation.receive(second.signals.press(small));
    await second.conversation.receive(second.signals.text('к ужину'));
    await second.conversation.receive(second.signals.press(refOf(after, send)));

    expect(saved.draft).toMatchObject({
      screen: saved.screen?.serial,
      address: { screen: 'inputUi/input/form' },
      target: { kind: 'action', action: 'send' },
      cursor: { kind: 'field', name: 'size' },
      page: 0,
    });
    expect(saved.draft?.serial).toBeGreaterThan(saved.screen?.serial ?? 0);
    expect(saved.serial).toBeGreaterThanOrEqual(saved.draft?.serial ?? 0);
    const texts = sent(after).map(text);
    expect(texts[0]).toContain('Шаг 3/3: Заметка');
    expect(texts.some((t) => t.includes('Экран обновился'))).toBe(false);
    expect(texts.some((t) => t.includes('недоступно'))).toBe(false);
    expect(w.calls.inputs).toEqual([{ kind: 'b', size: 's', note: 'к ужину' }]);
  });

  test('замечание к введённому — только в беседе автора: в журнале мессенджера своего собеседника, не в логе', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const a = w.conversationOf({ messenger });
    const b = w.conversationOf({ messenger, peer: PEER_B, person: B });
    await a.conversation.receive(a.signals.enter('start'));
    await a.conversation.receive(
      a.signals.press(refOf(messenger, 'Отправить')),
    );
    await a.conversation.receive(a.signals.press(refOf(messenger, 'Первый')));
    await a.conversation.receive(a.signals.press(refOf(messenger, next)));
    await b.conversation.receive(b.signals.enter('start'));
    await b.conversation.receive(
      b.signals.press(refOf(messenger, 'Отправить', PEER_B)),
    );

    await a.conversation.receive(a.signals.text('mark-z9-secret'));
    await b.conversation.receive(
      b.signals.press(refOf(messenger, 'Второй', PEER_B)),
    );

    const repeated = lastSent(messenger);
    expect(text(repeated).split('\n').slice(2, 4)).toEqual([
      'Не длиннее 8 знаков: mark-z9-secret',
      'Шаг 3/3: Заметка',
    ]);
    expect(cursorOf(a.conversation)).toBe('note');
    expect(sent(messenger, PEER_B).length).toBeGreaterThan(0);
    for (const entry of sent(messenger, PEER_B)) {
      expect(JSON.stringify(entry)).not.toContain('mark-z9');
    }
    expect(JSON.stringify(w.logger.records)).not.toContain('mark-z9');
    expect(w.calls.inputs).toEqual([]);
  });
});

describe('Conversation — отказ проверки первого текста основному действию (R-45)', () => {
  /** Беседа на экране «Срок»: текст уходит основному действию `write`. */
  const onTerm = async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('term'));
    const say = (value: string) => conversation.receive(signals.text(value));
    return { w, messenger, conversation, signals, say };
  };

  test('отвергнут первый текст — одно сообщение с замечанием, экран не тронут, мастера нет (D-UI-229)', async () => {
    const { w, messenger, conversation, say } = await onTerm();
    const before = messenger.journal.length;

    await say('через месяц');

    const after = messenger.journal.slice(before);
    expect(after.map((entry) => entry.op)).toEqual(['sent']);
    expect(shownText(messenger)).toBe('Срок — не длиннее 5 знаков');
    expect(labels(lastShown(messenger))).toEqual([]);
    expect(cursorOf(conversation)).toBeUndefined();
    expect(w.calls.inputs).toEqual([]);
  });

  test('после отказа — кнопка экрана выше нажимается сразу', async () => {
    const { w, messenger, conversation, signals, say } = await onTerm();
    const week = refOf(messenger, 'Через неделю');
    await say('через месяц');

    await conversation.receive(signals.press(week));

    expect(w.calls.pressed).toEqual(['week']);
  });

  test('после отказа /cancel — вид без подтверждения', async () => {
    const { messenger, conversation, signals, say } = await onTerm();
    await say('через месяц');

    await conversation.receive(signals.cancel());

    expect(shownText(messenger)).toBe('Срок');
  });

  test('два неверных текста — два замечания, экран показан один раз', async () => {
    const { messenger, say } = await onTerm();
    const before = messenger.journal.length;

    await say('через месяц');
    await say('через год');

    expect(
      messenger.journal
        .slice(before)
        .map((entry) => ('message' in entry ? text(entry as Shown) : entry.op)),
    ).toEqual(['Срок — не длиннее 5 знаков', 'Срок — не длиннее 5 знаков']);
  });

  test('отвергнут текст на вопросе о черновике другого действия — черновик цел, «Продолжить ввод» работает', async () => {
    const { messenger, conversation, signals, say } = await onTerm();
    await conversation.receive(signals.press(refOf(messenger, 'Памятка')));
    await say('раз');
    await conversation.receive(signals.enter('term'));
    await conversation.receive(signals.press(refOf(messenger, 'Памятка')));
    const resume = refOf(messenger, 'Продолжить ввод');

    await say('через месяц');
    const refused = shownText(messenger);
    await conversation.receive(signals.press(resume));

    expect(refused).toBe('Срок — не длиннее 5 знаков');
    expect(cursorOf(conversation)).toBe('body');
  });

  test('вход с отвергнутым текстом — экран ещё не показан: замечание вместе с видом', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });

    await conversation.receive(signals.enter('term', 'через месяц'));

    expect(shownText(messenger)).toBe('Срок — не длиннее 5 знаков\n\nСрок');
    expect(labels(lastShown(messenger))).toContain('Через неделю');
  });

  test('после отказа верный текст — мастер заново: срок принят, шаг причины', async () => {
    const { messenger, conversation, say } = await onTerm();
    await say('через месяц');

    await say('5дн');

    expect(cursorOf(conversation)).toBe('why');
    expect(shownText(messenger)).toContain('Причина');
  });

  test('отказ после принятого поля — шаг мастера с замечанием, введённое цело', async () => {
    const { w, messenger, conversation, say } = await onTerm();
    await say('5дн');

    await say('долгая');

    expect(cursorOf(conversation)).toBe('why');
    expect(shownText(messenger)).toContain('Причина — не длиннее 3 знаков');
    expect(labels(lastShown(messenger))).toContain(cancel);
    expect(w.calls.inputs).toEqual([]);
  });

  test('одно поле: отвергнут текст — замечание отдельным сообщением; верный текст исполняет действие сразу', async () => {
    const w = worldOf();
    const messenger = MemoryMessenger.editing();
    const { conversation, signals } = w.conversationOf({ messenger });
    await conversation.receive(signals.enter('remind'));

    await conversation.receive(signals.text('через месяц'));
    const refused = shownText(messenger);
    await conversation.receive(signals.text('5дн'));

    expect(refused).toBe('Срок — не длиннее 5 знаков');
    expect(w.calls.inputs).toEqual([{ term: '5дн' }]);
  });
});

/** Беседа на «Отчёте»: действие открыто кнопкой, ответы — текстом и кнопками. */
const reportOf = async (
  action: string,
  messenger: MemoryMessenger = MemoryMessenger.editing(),
) => {
  const w = worldOf();
  const { conversation, signals, kit } = w.conversationOf({ messenger });
  await conversation.receive(signals.enter('report'));
  const press = async (label: string) => {
    for (let turn = 0; turn < 4; turn += 1) {
      if (labels(lastShown(messenger)).includes(label)) break;
      if (!labels(lastShown(messenger)).includes(VIEW_TEXTS.more)) break;
      await conversation.receive(
        signals.press(refOf(messenger, VIEW_TEXTS.more)),
      );
    }
    await conversation.receive(signals.press(refOf(messenger, label)));
  };
  await press(action);
  return {
    calls: w.calls,
    kit,
    press,
    write: (value: string) => conversation.receive(signals.text(value)),
    body: () => text(lastShown(messenger)),
    labels: () => labels(lastShown(messenger)),
  };
};

const { clear } = WIZARD_TEXTS;
const question = `${REPORT_CONFIRM.label}\n\n${REPORT_CONFIRM.description}`;
const asked = (sent: string) => `${question}\n\n${sent}`;
const YES_NO = [VIEW_TEXTS.yes, VIEW_TEXTS.no];

describe('Conversation — единственное поле: видно, что уйдёт', () => {
  test('вопрос называет введённое; «Нет» — шаг с «Сейчас» и «Очистить»; после очистки — пропуск своей подписью, и вопрос его называет', async () => {
    const s = await reportOf('Отчитаться');

    await s.write('Помыл полы');

    expect(s.body()).toBe(asked('Отчёт: Помыл полы'));
    expect(s.labels()).toEqual(YES_NO);

    await s.press(VIEW_TEXTS.no);

    expect(s.body()).toBe('Введи: Отчёт\n\nСейчас: Помыл полы');
    expect(s.labels()).toEqual([next, clear, cancel]);

    await s.press(clear);

    expect(s.body()).toBe('Введи: Отчёт');
    expect(s.labels()).toEqual(['Без отчёта', cancel]);

    await s.press('Без отчёта');

    expect(s.body()).toBe(asked('Отчёт: Без отчёта'));
    await s.press(VIEW_TEXTS.yes);
    expect(s.calls.inputs).toEqual([{}]);
  });

  test('пропуск без своей подписи — в вопросе «—»', async () => {
    const s = await reportOf('Подписать');

    await s.press(next);

    expect(s.body()).toBe(asked(`Подпись: ${FORM_TEXTS.empty}`));
    expect(FORM_TEXTS.empty).toBe('—');
  });

  test('значение из кода экрана: на шаге «Сейчас» и «Очистить», в вопросе — оно же', async () => {
    const s = await reportOf('Назвать');

    expect(s.body()).toContain('Сейчас: Старое имя');
    expect(s.labels()).toEqual([next, clear, cancel]);

    await s.press(next);

    expect(s.body()).toBe(asked('Название: Старое имя'));
  });

  test('секрет: «задано» на шаге и в вопросе, самого значения нет', async () => {
    const s = await reportOf('Открыть');

    await s.write('pin-secret-77');

    const sent = s.body();
    await s.press(VIEW_TEXTS.no);
    expect(sent).toContain('Код: задано');
    expect(s.body()).toContain('Сейчас: задано');
    expect(`${sent}${s.body()}`).not.toContain('pin-secret-77');
    expect(s.labels()).toContain(clear);
  });

  test('длинное значение обрезано «…» и в вопросе, и в «Сейчас»', async () => {
    const s = await reportOf('Назвать');
    const long = 'д'.repeat(150);

    await s.write(long);
    const sent = s.body();
    await s.press(VIEW_TEXTS.no);

    expect(sent).toBe(asked(`Название: ${'д'.repeat(120)}…`));
    expect(s.body()).toContain(`Сейчас: ${'д'.repeat(120)}…`);
  });

  test('ввод, не прошедший проверку, — без «Сейчас» и без «Очистить»: такое не уйдёт', async () => {
    const s = await reportOf('Назвать');

    await s.write('д'.repeat(201));

    expect(s.body()).toContain('Не длиннее 200 знаков');
    expect(s.body()).not.toContain('Сейчас');
    expect(s.labels()).toEqual([cancel]);
  });

  test('ввод из одних пробелов — в вопросе «—», на шаге «Сейчас» нет', async () => {
    const s = await reportOf('Подписать');

    await s.write('   ');
    const sent = s.body();
    await s.press(VIEW_TEXTS.no);

    expect(sent).toBe(asked(`Подпись: ${FORM_TEXTS.empty}`));
    expect(s.body()).not.toContain('Сейчас');
  });

  test('значение в несколько строк — одной строкой', async () => {
    const s = await reportOf('Назвать');

    await s.write('раз\nдва');
    const sent = s.body();
    await s.press(VIEW_TEXTS.no);

    expect(sent).toBe(asked('Название: раз два'));
    expect(s.body()).toContain('Сейчас: раз два');
  });

  test('второй текст при вопросе — новый вопрос говорит, что прежний заменён', async () => {
    const s = await reportOf('Отчитаться');
    await s.write('Помыл полы');

    await s.write('Вынес мусор');

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.replaced}\n\n${asked('Отчёт: Вынес мусор')}`,
    );
    expect(CONVERSATION_TEXTS.replaced).toBe('Прежний текст заменён.');

    await s.press(VIEW_TEXTS.yes);
    expect(s.calls.inputs).toEqual([{ report: 'Вынес мусор' }]);
  });

  test('строка о замене — только в вопросе после замены: «Нет» и «След.» спрашивают без неё', async () => {
    const s = await reportOf('Отчитаться');
    await s.write('А');
    await s.write('Б');
    await s.press(VIEW_TEXTS.no);

    await s.press(next);

    expect(s.body()).toBe(asked('Отчёт: Б'));
  });

  test('тот же текст ещё раз — без строки о замене', async () => {
    const s = await reportOf('Отчитаться');
    await s.write('Помыл полы');

    await s.write('Помыл полы');

    expect(s.body()).toBe(asked('Отчёт: Помыл полы'));
  });

  test('текст после «Нет» — без строки о замене: прежний был на виду', async () => {
    const s = await reportOf('Отчитаться');
    await s.write('Помыл полы');
    await s.press(VIEW_TEXTS.no);

    await s.write('Вынес мусор');

    expect(s.body()).toBe(asked('Отчёт: Вынес мусор'));
  });

  test('значение из кода, а не введённое, — без строки о замене', async () => {
    const s = await reportOf('Назвать');
    await s.press(next);

    await s.write('Новое имя');

    expect(s.body()).toBe(asked('Название: Новое имя'));
  });

  test('windowed: набор номерами — «Выбрано» видно и при одном поле', async () => {
    const s = await reportOf(
      'Дни',
      MemoryMessenger.windowed(() => 0),
    );

    await s.write('1, 3');

    expect(s.body()).toContain('Выбрано: MON, WED');
  });

  test('все варианты кнопками — строки «Выбрано» нет: выбранное отмечено', async () => {
    const s = await reportOf('Дни');

    await s.press('MON');

    expect(s.labels()).toContain('✅ MON');
    expect(s.body()).not.toContain('Выбрано');
  });

  test('два поля: вопрос прежний — всё показал «Итог»', async () => {
    const s = await reportOf('Пара');
    await s.write('раз');
    await s.write('два');

    await s.press(send);

    expect(s.body()).toBe(question);
  });

  test('отправленное значение из кода экрана под сомнением: отмена без вопроса называет неизвестный исход', async () => {
    const s = await reportOf('Сохранить');
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(
        ErrorDef.serialize(
          CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
        ),
      ),
    );
    await s.press(next);

    await s.press(cancel);

    expect(s.body()).toBe(`${CONVERSATION_TEXTS.inputUnsure}\n\nОтчёт`);
  });
});
