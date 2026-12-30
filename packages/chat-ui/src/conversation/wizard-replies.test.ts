import { describe, expect, test } from 'bun:test';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { FORM_TEXTS } from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  REQUEST_ID,
  SKIP_WORD,
  WizardAppDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import type { ConversationSnapshot } from './conversation.types';

// Сообщения мастера чата (D-UI-136): снимки шага и итога на экране «Заявка» —
// текст дословно, подписи кнопок по возможностям мессенджера. `editing`
// (вариантов много) и `windowed` (три варианта: лесенка убирает «Очистить»,
// варианты выбора идут номерами в тексте). Строки полосы считает `WizardStrip`
// при бюджете 32 (счётчики со стрелками). Набор вводится и текстом «1 3» —
// нажатием он проверяется тестами беседы.

const A = testUuid(1);
const PEER = 'peer-a';

const MESSENGERS = [
  ['editing', () => MemoryMessenger.editing()],
  ['windowed', () => MemoryMessenger.windowed(() => 0)],
] as const;

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

/** Кнопка отключена: подпись с пометкой `🚫` (D-UI-105). */
const off = (label: string) => `${VIEW_TEXTS.disabledMark} ${label}`;

/** Беседа на исполнителе с заглушками; сигналы и просмотр журнала мессенджера. */
const sceneOf = (
  messenger: MemoryMessenger,
  snapshot?: ConversationSnapshot,
) => {
  const calls = wizardCalls();
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(wizardLoaders(calls));
  let requests = 0;
  let epochs = 0;
  // Второй процесс над тем же мессенджером: id сигналов не повторяются.
  let ids = messenger.journal.length * 100;
  const conversation = new Conversation(
    {
      app: WizardAppDef,
      runtime: kit.runtime,
      actions: kit.actions,
      contexts: { context: async () => testRenderContext },
      traces: new DialogTraces(() => {
        requests += 1;
        return `r-${requests}`;
      }),
      views: wizardViews(),
      messenger,
      logger,
      peer: PEER,
      person: A,
      home: 'start',
      epochs: () => {
        epochs += 1;
        return `ep${String(epochs).padStart(3, '0')}`;
      },
    },
    snapshot,
  );
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: PEER, sender: 'sender-a' };
  };
  const shown = (): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown => entry.op === 'sent' || entry.op === 'edited',
    );
  /** Последнее показанное сообщение с кнопками: шаг, итог или вид. */
  const latest = (): Shown => {
    const entry = shown()
      .reverse()
      .find((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('сообщений с кнопками нет');
    return entry;
  };
  const refOf = (label: string): string => {
    const option = latest().message.options.find((o) => o.label === label);
    if (option === undefined) {
      throw new Error(
        `нет кнопки «${label}»: ${latest()
          .message.options.map((o) => o.label)
          .join(' | ')}`,
      );
    }
    return option.ref;
  };
  const pressRef = (ref: string) =>
    conversation.receive({
      ...head(),
      kind: 'press',
      ref,
      press: `p-${ids}`,
    });
  const press = (label: string) => pressRef(refOf(label));
  return {
    calls,
    logger,
    messenger,
    conversation,
    enter: (entry: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    press,
    pressRef,
    refOf,
    /** Кнопка вида: на `windowed` её может не быть на первой странице — листаем «Ещё». */
    open: async (label: string) => {
      for (let turn = 0; turn < 4; turn += 1) {
        if (latest().message.options.some((o) => o.label === label)) {
          await press(label);
          return;
        }
        await press(VIEW_TEXTS.more);
      }
      throw new Error(`кнопки «${label}» нет на страницах вида`);
    },
    latest,
    /** Текст последнего сообщения с кнопками. */
    body: () => PlainText.of(latest().message.text),
    labels: () => latest().message.options.map((o) => o.label),
    /** Журнал мессенджера после записи `from`: показы, правки, уходы, ответы. */
    since: (from: number) => messenger.journal.slice(from),
    /** Тексты реакции беседы после `from`: ответы на нажатие и новые сообщения. */
    reactions: (from: number): string[] =>
      messenger.journal.slice(from).flatMap((entry) => {
        if (entry.op === 'answered') {
          return entry.text === undefined ? [] : [entry.text];
        }
        return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
      }),
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** Заявка: нажато «Создать», шаг «Название». */
const begin = async (s: Scene, action = 'Создать') => {
  await s.enter('start');
  await s.open(action);
};

const atPriority = async (s: Scene) => {
  await begin(s);
  await s.text('Помыть полы');
};

const atDays = async (s: Scene) => {
  await atPriority(s);
  await s.text('Срочный');
};

const atDueOn = async (s: Scene) => {
  await atDays(s);
  await s.text('1 3');
  await s.press(WIZARD_TEXTS.next);
};

const atComment = async (s: Scene) => {
  await atDueOn(s);
  await s.text('12.12.2026 09:30');
};

const atSummary = async (s: Scene) => {
  await atComment(s);
  await s.press(WIZARD_TEXTS.next);
};

/** Правка: нажато «Править», пройдено `steps` шагов «След.» с первого поля. */
const editing = async (s: Scene, steps: number) => {
  await begin(s, 'Править');
  for (let step = 0; step < steps; step += 1) {
    await s.press(WIZARD_TEXTS.next);
  }
};

const TITLE_STRIP = '🔵 Название › ⚪ Приоритет · 3→';
const TITLE_HINTS = [
  'Подсказка: Коротко: что нужно сделать',
  'Пример: Помыть полы',
  'Пределы: от 1 до 80 символов',
];
const PRIORITY_STRIP = '←1 · 🔵 Приоритет › ⚪ Дни · 2→';
const DUE_STRIP = '←3 · 🔵 Срок › ⚪ Комментарий › Итог';
const DUE_HINTS = [
  'Подсказка: Когда задача должна быть готова',
  'Формат: ДД.ММ.ГГГГ ЧЧ:ММ по времени UTC+5',
  'Пример: 31.12.2026 18:00',
];

/** Кнопки по возможностям: `editing` — все, `windowed` — лесенка без «Очистить». */
type Labels = { editing: string[]; windowed: string[] };

type State = {
  readonly name: string;
  readonly flow: (s: Scene) => Promise<void>;
  /** Строки сообщения; у `windowed` при `numbered` — ещё и номера вариантов в конце. */
  readonly lines: string[];
  readonly labels: Labels;
  /** Номера вариантов в тексте на `windowed`: `1. Подпись`, по строке. */
  readonly numbered?: string[];
};

const { prev, next, clear, cancel, send } = WIZARD_TEXTS;

/** Состояния шага по порядку: первый шаг, ввод, замечание, правка, секрет. */
const STATES: readonly State[] = [
  {
    name: '1 · первый шаг, пусто',
    flow: begin,
    lines: [TITLE_STRIP, '', 'Шаг 1/5: Название', ...TITLE_HINTS],
    labels: {
      editing: [off(prev), off(next), cancel],
      windowed: [off(prev), off(next), cancel],
    },
  },
  {
    name: '2 · шаг с введённым значением («Пред.»)',
    flow: async (s) => {
      await atPriority(s);
      await s.press(prev);
    },
    lines: [
      TITLE_STRIP,
      '',
      'Шаг 1/5: Название',
      'Сейчас: Помыть полы',
      ...TITLE_HINTS,
    ],
    labels: {
      editing: [off(prev), next, clear, cancel],
      windowed: [off(prev), next, cancel],
    },
  },
  {
    name: '3 · обязательное пусто (дата)',
    flow: atDueOn,
    lines: [DUE_STRIP, '', 'Шаг 4/5: Срок', ...DUE_HINTS],
    labels: {
      editing: [prev, off(next), cancel],
      windowed: [prev, off(next), cancel],
    },
  },
  {
    name: '4б · одиночный выбор, ничего не выбрано',
    flow: atPriority,
    lines: [PRIORITY_STRIP, '', 'Шаг 2/5: Приоритет'],
    numbered: ['1. Обычный', '2. Срочный'],
    labels: {
      editing: ['Обычный', 'Срочный', prev, off(next), cancel],
      windowed: [prev, off(next), cancel],
    },
  },
  {
    name: '7 · дата со значением',
    flow: async (s) => {
      await atComment(s);
      await s.press(prev);
    },
    lines: [
      DUE_STRIP,
      '',
      'Шаг 4/5: Срок',
      'Сейчас: 12.12.2026 09:30',
      ...DUE_HINTS,
    ],
    labels: {
      editing: [prev, next, clear, cancel],
      windowed: [prev, next, cancel],
    },
  },
  {
    name: '9 · итог при создании',
    flow: atSummary,
    lines: [
      '←4 · ⚪ Комментарий › 🔵 Итог',
      '',
      'Итог',
      'Название: Помыть полы',
      'Приоритет: Срочный',
      'Дни: Пн, Ср',
      'Срок: 12.12.2026 09:30',
      'Комментарий: —',
    ],
    labels: {
      editing: [prev, send, cancel],
      windowed: [prev, send, cancel],
    },
  },
  {
    name: '8 · секрет при правке, задан на сервере (без «Очистить»)',
    flow: (s) => editing(s, 5),
    lines: [
      '←5 · 🔵 Код доступа › Итог',
      '',
      'Шаг 6/6: Код доступа',
      'Сейчас: задано',
      FORM_TEXTS.secretHint,
    ],
    labels: {
      editing: [prev, next, cancel],
      windowed: [prev, next, cancel],
    },
  },
  {
    name: '10 · итог при правке, есть изменения',
    flow: async (s) => {
      await begin(s, 'Править');
      await s.text('Помыть полы завтра');
      for (let step = 0; step < 5; step += 1) await s.press(next);
    },
    lines: [
      '←5 · ✅ Код доступа › 🔵 Итог',
      '',
      'Итог',
      '✏️ Название: Помыть полы завтра',
      'Приоритет: Обычный',
      'Дни: Пн',
      'Срок: 12.12.2026 09:30',
      'Комментарий: Позвонить в управляющую компанию',
      'Код доступа: задано',
    ],
    labels: {
      editing: [prev, send, cancel],
      windowed: [prev, send, cancel],
    },
  },
  {
    name: '10б · итог при правке, ничего не изменено',
    flow: (s) => editing(s, 6),
    lines: [
      '←5 · ✅ Код доступа › 🔵 Итог',
      '',
      'Итог',
      'Название: Помыть полы',
      'Приоритет: Обычный',
      'Дни: Пн',
      'Срок: 12.12.2026 09:30',
      'Комментарий: Позвонить в управляющую компанию',
      'Код доступа: задано',
    ],
    labels: {
      editing: [prev, off(send), cancel],
      windowed: [prev, off(send), cancel],
    },
  },
];

describe.each(MESSENGERS)('Мастер — снимки шага и итога (%s)', (name, make) => {
  test.each(STATES)('$name', async (state) => {
    const s = sceneOf(make());

    await state.flow(s);

    const text = s.body();
    const base = state.lines.join('\n');
    if (name === 'windowed' && state.numbered !== undefined) {
      expect(text).toStartWith(base);
      expect(text).toEndWith(state.numbered.join('\n'));
    } else {
      expect(text).toBe(base);
    }
    expect(s.labels()).toEqual(state.labels[name]);
  });

  test('шаги и итог не режутся стражем лимитов: кнопок не больше предела, нет ошибок в логе', async () => {
    const s = sceneOf(make());
    const max = s.messenger.capabilities.options.max;

    await atSummary(s);

    for (const entry of s.since(0)) {
      if (entry.op === 'sent' || entry.op === 'edited') {
        expect(entry.message.options.length).toBeLessThanOrEqual(max);
      }
    }
    expect(s.logger.records.filter((r) => r.level === 'error')).toEqual([]);
  });
});

describe('Мастер — одиночный выбор, текущий вариант', () => {
  test('«✅ Подпись» у выбранного варианта; строки «Сейчас» у выбора нет (editing)', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atPriority(s);
    await s.text('Обычный');
    await s.press(prev);

    expect(s.body()).toBe(
      ['←1 · 🔵 Приоритет › ⚪ Дни · 2→', '', 'Шаг 2/5: Приоритет'].join('\n'),
    );
    expect(s.labels()).toEqual([
      '✅ Обычный',
      'Срочный',
      prev,
      next,
      clear,
      cancel,
    ]);
  });
});

describe('Мастер — выбор нажатием и текстом (editing)', () => {
  test('нажатие варианта ведёт дальше и правит сообщение на месте: ни нового сообщения, ни ухода', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atPriority(s);
    const step = s.latest();
    const from = s.messenger.journal.length;

    await s.press('Срочный');

    const [change, ...rest] = s.since(from);
    expect(change).toMatchObject({ op: 'edited', handle: step.handle });
    expect(rest.map((entry) => entry.op)).toEqual(['answered']);
    expect(s.body()).toStartWith('←2 · 🔵 Дни › ⚪ Срок · 1→\n\nШаг 3/5: Дни');
  });

  test('текстовый ответ — новое сообщение, прежнее шаг-сообщение уходит (retire)', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atPriority(s);
    const step = s.latest();
    const from = s.messenger.journal.length;

    await s.text('Срочный');

    const ops = s.since(from).map((entry) => entry.op);
    expect(ops).toEqual(['retired', 'sent']);
    expect(s.since(from)[0]).toMatchObject({ handle: step.handle });
    expect(s.body()).toStartWith('←2 · 🔵 Дни › ⚪ Срок · 1→\n\nШаг 3/5: Дни');
  });
});

describe('Мастер — windowed не правит сообщения', () => {
  test('нажатие навигации — новое сообщение шага, а не правка', async () => {
    const s = sceneOf(MemoryMessenger.windowed(() => 0));
    await atPriority(s);
    const from = s.messenger.journal.length;

    await s.press(prev);

    const journal = s.since(from);
    expect(journal.some((entry) => entry.op === 'edited')).toBe(false);
    expect(journal.filter((entry) => entry.op === 'sent')).toHaveLength(1);
    expect(s.body()).toStartWith(`${TITLE_STRIP}\n\nШаг 1/5: Название`);
  });
});

describe.each(MESSENGERS)('Мастер — кнопки и причины (%s)', (_name, make) => {
  test('«◀️ Пред.» на первом шаге отключена, тост «Это первый шаг», курсор на месте', async () => {
    const s = sceneOf(make());
    await begin(s);
    const from = s.messenger.journal.length;

    await s.press(off(prev));

    expect(s.reactions(from)).toEqual([WIZARD_TEXTS.first]);
    expect(s.conversation.snapshot().draft?.cursor).toEqual({
      kind: 'field',
      name: 'title',
    });
  });

  test('«След.» отключена при пустом обязательном: причина — «Заполни: Название»', async () => {
    const s = sceneOf(make());
    await begin(s);
    const from = s.messenger.journal.length;

    await s.press(off(next));

    expect(s.reactions(from)).toEqual(['Заполни: Название']);
    expect(s.conversation.snapshot().draft?.cursor).toEqual({
      kind: 'field',
      name: 'title',
    });
  });

  test('«След.» при замечании поля: причина — текст замечания, значение не потеряно', async () => {
    const s = sceneOf(make());
    await atDueOn(s);
    await s.text('мусор');
    const from = s.messenger.journal.length;

    await s.press(off(next));

    expect(s.reactions(from)).toEqual(['Укажи дату и время']);
    expect(s.conversation.snapshot().draft?.cursor).toEqual({
      kind: 'field',
      name: 'dueOn',
    });
  });

  test('«✅ Отправить» при правке без изменений отключена: «Ничего не изменилось», ничего не отправлено', async () => {
    const s = sceneOf(make());
    await editing(s, 6);
    const from = s.messenger.journal.length;

    await s.press(off(send));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.unchanged]);
    expect(s.calls.sent).toEqual([]);
  });
});

describe('Мастер — «Очистить» при создании', () => {
  test('снимает значение, курсор на месте, «Очистить» исчезает', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atPriority(s);
    await s.press(prev);

    await s.press(clear);

    expect(s.body()).toBe(
      [TITLE_STRIP, '', 'Шаг 1/5: Название', ...TITLE_HINTS].join('\n'),
    );
    expect(s.labels()).toEqual([off(prev), off(next), cancel]);
  });
});

describe('Мастер — «Очистить» при правке', () => {
  test('поле без `null` в схеме: кнопки нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());

    await editing(s, 4);

    expect(s.labels()).toEqual([prev, next, cancel]);
  });

  // Снимок 0.66.0: у такого поля стояла «🚫 Очистить», её ссылка — та же
  // запись мастера, что у кнопки «Очистить».
  test('кнопка старого сообщения: «Очистить нельзя…», значение на месте', async () => {
    const before = sceneOf(MemoryMessenger.editing());
    await editing(before, 4);
    const snapshot = before.conversation.snapshot();
    const back = before.refOf(prev);
    const entry = snapshot.refs.find((item) => item.ref === back);
    if (entry?.kind !== 'wizard') throw new Error('нет ссылки мастера');
    const after = sceneOf(before.messenger, {
      ...snapshot,
      refs: [
        ...snapshot.refs,
        { ...entry, ref: 'old-clear', act: 'clear', label: clear },
      ],
    });
    const from = after.messenger.journal.length;

    await after.pressRef('old-clear');

    expect(after.reactions(from)).toEqual([FORM_TEXTS.clearRefused]);
    expect(after.body()).toBe(before.body());
  });

  test('секрет, заданный на сервере: «Очистить» нет; введённый в этой форме — есть, значение «задано»', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await editing(s, 5);
    const assigned = s.labels();

    await s.text('Секрет-1');
    await s.press(prev);

    expect(assigned).not.toContain(clear);
    expect(s.labels()).toEqual([prev, next, clear, cancel]);
    expect(s.body()).toContain('Сейчас: задано');
    // Секрет не уходит ни в одно сообщение мастера.
    for (const entry of s.since(0)) {
      if (entry.op === 'sent' || entry.op === 'edited') {
        expect(PlainText.of(entry.message.text)).not.toContain('Секрет-1');
      }
    }
  });

  test('секрет не задан на сервере: «Сейчас: не задано», подсказка есть, «Очистить» нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await s.enter('board');
    await s.press('Открыть другую');
    await s.press('Править');
    for (let step = 0; step < 5; step += 1) await s.press(next);

    expect(s.body()).toBe(
      [
        '←5 · 🔵 Код доступа › Итог',
        '',
        'Шаг 6/6: Код доступа',
        'Сейчас: не задано',
        FORM_TEXTS.secretHint,
      ].join('\n'),
    );
    expect(s.labels()).toEqual([prev, next, cancel]);
  });
});

describe.each(MESSENGERS)('Мастер — состав строк (%s)', (_name, make) => {
  test('замечание поля — следом за полосой, затем «Шаг N/M»; полоса помечает шаг «⚠️»', async () => {
    const s = sceneOf(make());
    await atDueOn(s);

    await s.text('мусор');

    const lines = s.body().split('\n');
    expect(lines.slice(0, 4)).toEqual([
      '←3 · ⚠️ Срок › ⚪ Комментарий › Итог',
      '',
      'Укажи дату и время',
      'Шаг 4/5: Срок',
    ]);
    expect(s.body()).toContain('Формат: ДД.ММ.ГГГГ ЧЧ:ММ');
  });

  test('значение в шаге — одной строкой: перевод строки заменён пробелом', async () => {
    const s = sceneOf(make());
    await atComment(s);
    await s.text('один\nдва');
    await s.press(prev);

    expect(s.body().split('\n')).toContain('Сейчас: один два');
  });

  test('значение в шаге длиннее 120 знаков обрезано: 120 и «…»', async () => {
    const s = sceneOf(make());
    await atComment(s);
    await s.text('ж'.repeat(123));
    await s.press(prev);

    expect(s.body()).toBe(
      [
        '←3 · ✅ Срок › 🔵 Комментарий › Итог',
        '',
        'Шаг 5/5: Комментарий',
        `Сейчас: ${'ж'.repeat(120)}…`,
        'Пределы: не длиннее 1000 символов',
      ].join('\n'),
    );
  });

  test('значение в строке итога длиннее 80 знаков обрезано: 80 и «…»; перевод строки — пробел', async () => {
    const s = sceneOf(make());
    await atComment(s);

    await s.text('ж'.repeat(200));
    const long = s.body().split('\n');
    await s.press(prev);
    await s.text('один\nдва');

    expect(long).toContain(`Комментарий: ${'ж'.repeat(80)}…`);
    expect(s.body().split('\n')).toContain('Комментарий: один два');
  });
});

describe.each(MESSENGERS)(
  'Мастер — длинный текст без счётчика (%s)',
  (_name, make) => {
    test('длина и предел порта не показываются: предел — строкой «Пределы», если задан, превышение — замечанием', async () => {
      const s = sceneOf(make());
      await s.enter('extra');
      await s.open('Написать');
      await s.text('Тема');
      await s.text('😀'.repeat(10));
      await s.press(prev);

      expect(s.body().split('\n').slice(2)).toEqual([
        'Шаг 2/2: Текст',
        `Сейчас: ${'😀'.repeat(10)}`,
      ]);
    });
  },
);

describe.each(MESSENGERS)(
  'Мастер — одно поле, без итога (%s)',
  (_name, make) => {
    test('нет полосы, «Шаг 1/1» и итога: вопрос поля абзацами; пустое обязательное — без «След.» (D-UI-160)', async () => {
      const s = sceneOf(make());
      await begin(s, 'К части');

      expect(s.body()).toBe('Введи: Часть\n\nПределы: от 1 до 99, целое');
      expect(s.labels()).toEqual([cancel]);
    });

    test('текст сразу отправляет: мастера больше нет, дальше — вид экрана', async () => {
      const s = sceneOf(make());
      await begin(s, 'К части');

      await s.text('7');

      expect(s.calls.sent).toEqual([
        {
          action: 'jumpTo',
          id: REQUEST_ID,
          input: { part: 7 },
          expectedVersion: undefined,
        },
      ]);
      expect(s.body()).toBe('Заявка');
      expect(s.conversation.snapshot().draft).toBeUndefined();
    });

    test('«След.» со значением из кода экрана отправляет', async () => {
      const s = sceneOf(make());
      await s.enter('extra');
      await s.open('Быстро');

      expect(s.labels()).toEqual([next, clear, cancel]);
      await s.press(next);

      expect(s.calls.sent).toEqual([
        {
          action: 'quick',
          id: undefined,
          input: { pace: 3 },
          expectedVersion: undefined,
        },
      ]);
      expect(s.conversation.snapshot().draft).toBeUndefined();
    });
  },
);

describe.each(MESSENGERS)(
  'Мастер — подпись пропуска необязательного поля (%s)',
  (_name, make) => {
    test('единственное поле: пустое — своя подпись вместо «След.», нажатие отправляет без значения', async () => {
      const s = sceneOf(make());
      await s.enter('extra');
      await s.open('Отказать');

      expect(s.labels()).toEqual([SKIP_WORD, cancel]);
      await s.press(SKIP_WORD);

      expect(s.calls.sent).toEqual([
        {
          action: 'decline',
          id: undefined,
          input: {},
          expectedVersion: undefined,
        },
      ]);
    });

    test('шаг мастера: пустое — своя подпись, со значением — «След. ▶️»', async () => {
      const s = sceneOf(make());
      await s.enter('extra');
      await s.open('Ответить');
      await s.text('Тема');

      expect(s.labels()).toContain(SKIP_WORD);
      expect(s.labels()).not.toContain(next);

      await s.text('спасибо');
      await s.press(prev);

      expect(s.labels()).toContain(next);
      expect(s.labels()).not.toContain(SKIP_WORD);
    });

    test('шаг обязательного поля — «След.» без подписи пропуска', async () => {
      const s = sceneOf(make());
      await s.enter('extra');
      await s.open('Ответить');

      expect(s.labels()).toContain(off(next));
      expect(s.labels()).not.toContain(SKIP_WORD);
    });
  },
);

describe('Мастер — локальное действие с полем', () => {
  test('поле локального действия собирается тем же мастером, после ввода исполняется локально', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await s.enter('extra');
    await s.press('Заметка');

    expect(s.body()).toBe('Введи: Заметка');
    await s.text('купить хлеб');

    expect(s.conversation.screen()?.state).toEqual({ memo: 'купить хлеб' });
    expect(s.conversation.snapshot().draft).toBeUndefined();
  });
});

describe.each(MESSENGERS)('Мастер — жирные подписи (%s)', (_name, make) => {
  /** Жирные фрагменты последнего сообщения по порядку. */
  const bold = (s: Scene): string[] =>
    s
      .latest()
      .message.text.filter((fragment) => fragment.styles.includes('bold'))
      .map((fragment) => fragment.text);

  test('шаг: полоса, «Шаг N/M:», «Сейчас:», «Подсказка:», «Пример:», «Пределы:» — жирные', async () => {
    const s = sceneOf(make());
    await atPriority(s);
    await s.press(prev);

    expect(bold(s)).toEqual([
      TITLE_STRIP,
      'Шаг 1/5:',
      'Сейчас:',
      'Подсказка:',
      'Пример:',
      'Пределы:',
    ]);
  });

  test('итог: полоса, «Итог» и подписи строк — жирные, значения — нет', async () => {
    const s = sceneOf(make());
    await atSummary(s);

    expect(bold(s)).toEqual([
      '←4 · ⚪ Комментарий › 🔵 Итог',
      'Итог',
      'Название:',
      'Приоритет:',
      'Дни:',
      'Срок:',
      'Комментарий:',
    ]);
  });
});

describe.each(MESSENGERS)(
  'Мастер — значение даты строчным кодом (%s)',
  (_name, make) => {
    /** Фрагменты последнего сообщения со стилем `code` по порядку. */
    const code = (s: Scene): string[] =>
      s
        .latest()
        .message.text.filter((fragment) => fragment.styles.includes('code'))
        .map((fragment) => fragment.text);

    // Строчный код мессенджер копирует по нажатию: значение и пример даты
    // человек берёт за основу ввода и правит (D-UI-146).
    test('шаг даты: «Сейчас» и «Пример» — строчный код, подписи — жирные', async () => {
      const s = sceneOf(make());
      await atComment(s);
      await s.press(prev);

      expect(code(s)).toEqual(['12.12.2026 09:30', '31.12.2026 18:00']);
    });

    test('шаг текста: значение и пример — без кода', async () => {
      const s = sceneOf(make());
      await atPriority(s);
      await s.press(prev);

      expect(code(s)).toEqual([]);
    });

    test('итог: значение даты — без кода (обзор, не основа ввода)', async () => {
      const s = sceneOf(make());
      await atSummary(s);

      expect(code(s)).toEqual([]);
    });
  },
);
