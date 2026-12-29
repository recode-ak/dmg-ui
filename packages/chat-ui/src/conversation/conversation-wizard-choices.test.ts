import { describe, expect, test } from 'bun:test';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { FORM_TEXTS } from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import { LONG_LABEL } from '../../testing/wizard-form.fixture';
import {
  WizardAppDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DialogTraces } from '../dialog/dialog-traces';
import { Graphemes } from '../limit/graphemes';
import { PlainText } from '../message/plain-text';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import type { ConversationSnapshot } from './conversation.types';

// Множественный выбор нажатием в мастере чата (D-UI-136): состояния набора —
// предел, «🚫» на пределе, «Выбрано», снятие повторным нажатием; страницы
// «Ещё» и номера в тексте на узких каналах, правка на месте, набор из одного
// поля, подпись варианта у предела кнопки, круг снимка.
// Экраны — «Заявка» (`Дни`: 7 вариантов, от 1 до 3) и «Выбор» («Неделя» —
// один набор, «Команда» — название и 25 участников, от 2 до 3): фикстура
// `testing/wizard-screen.fixture`.

const A = testUuid(1);
const PEER = 'peer-a';

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const { prev, next, clear, cancel } = WIZARD_TEXTS;

/** Кнопка отключена: подпись с пометкой `🚫` (D-UI-105). */
const off = (label: string) => `${VIEW_TEXTS.disabledMark} ${label}`;

/** Выбранный вариант: подпись с «✅». */
const on = (label: string) => `✅ ${label}`;

const BASE = MemoryMessenger.editing().capabilities;

/** Правит сообщения, вариантов не больше `max` на сообщение: лесенка на `editing`. */
const narrow = (max: number) =>
  new MemoryMessenger({
    capabilities: { ...BASE, options: { ...BASE.options, max } },
  });

/** Не правит сообщения и не отвечает на нажатие, вариантов много: нажатие — новое сообщение. */
const plain = () =>
  new MemoryMessenger({
    capabilities: { ...BASE, edit: false, pressAnswer: undefined },
  });

/** Обращения беседы к порту: показ, правка и уход (DEBT-UI-26 — число вызовов на нажатие). */
class PortCalls {
  private readonly ops: string[] = [];

  constructor(messenger: MemoryMessenger) {
    const { show, update, retire } = messenger;
    messenger.show = (...args) => {
      this.ops.push('show');
      return show.apply(messenger, args);
    };
    messenger.update = (...args) => {
      this.ops.push('update');
      return update.apply(messenger, args);
    };
    messenger.retire = (...args) => {
      this.ops.push('retire');
      return retire.apply(messenger, args);
    };
  }

  /** Обращения с прошлого вызова, по порядку. */
  drain(): string[] {
    return this.ops.splice(0);
  }
}

/** Беседа на исполнителе с заглушками; `snapshot` — беседа после перезапуска. */
const sceneOf = (
  messenger: MemoryMessenger,
  options: { readonly snapshot?: ConversationSnapshot } = {},
) => {
  const calls = wizardCalls();
  const logger = new MemoryLogger();
  const kit = new RuntimeKit(wizardLoaders(calls));
  const port = new PortCalls(messenger);
  let requests = 0;
  let epochs = 0;
  let ids = 0;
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
    options.snapshot,
  );
  const head = () => {
    ids += 1;
    return {
      id: `s-${ids}-${options.snapshot === undefined ? 'a' : 'b'}`,
      peer: PEER,
      sender: 'sender-a',
    };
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
  const press = (label: string) =>
    conversation.receive({
      ...head(),
      kind: 'press',
      ref: refOf(label),
      press: `p-${ids}`,
    });
  return {
    calls,
    logger,
    messenger,
    conversation,
    port,
    enter: (entry: string) =>
      conversation.receive({ ...head(), kind: 'enter', entry }),
    text: (text: string) =>
      conversation.receive({ ...head(), kind: 'text', text }),
    press,
    /** Нажатия по очереди. */
    pressAll: async (...labels: string[]) => {
      for (const label of labels) await press(label);
    },
    /** Кнопка вида: на узком канале её может не быть на первой странице — листаем «Ещё». */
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
    /** Журнал мессенджера после записи `from`. */
    since: (from: number) => messenger.journal.slice(from),
    /** Тексты реакции беседы после `from`: ответы на нажатие и новые сообщения. */
    reactions: (from: number): string[] =>
      messenger.journal.slice(from).flatMap((entry) => {
        if (entry.op === 'answered') {
          return entry.text === undefined ? [] : [entry.text];
        }
        return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
      }),
    /** Сообщения беседы: ни одного сверх лимитов — страж не резал и не отверг. */
    undelivered: () =>
      messenger.journal.filter((entry) => entry.op === 'undelivered'),
    draft: () => conversation.snapshot().draft,
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** «Заявка» → «Создать»: шаг «Дни» (приоритет введён), курсор на наборе. */
const atDays = async (s: Scene) => {
  await s.enter('start');
  await s.open('Создать');
  await s.text('Помыть полы');
  await s.text('Срочный');
};

/** «Выбор» → «Команда»: название введено, курсор на «Состав». */
const atTeam = async (s: Scene) => {
  await s.enter('pick');
  await s.open('Команда');
  await s.text('Отряд');
};

/** «Выбор» → «Неделя»: единственное поле — набор. */
const atWeek = async (s: Scene) => {
  await s.enter('pick');
  await s.open('Неделя');
};

const DAYS_STRIP = '←2 · 🔵 Дни › ⚪ Срок · 1→';
const DAYS_HEAD = [DAYS_STRIP, '', 'Шаг 3/5: Дни'];
const LIMITS = 'Можно несколько · от 1 до 3';
const ALL_DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const SERVICE = [prev, next, clear, cancel];

describe('Мастер — набор нажатием (editing): состояния 5а–5д', () => {
  test('5а · ничего не выбрано: «Выбрано» нет, «След.» отключена, «Очистить» нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());

    await atDays(s);

    expect(s.body()).toBe([...DAYS_HEAD, LIMITS].join('\n'));
    expect(s.labels()).toEqual([...ALL_DAYS, prev, off(next), cancel]);
  });

  test('5а · «След.» без выбора: причина — «Заполни: Дни», шаг на месте', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    const from = s.messenger.journal.length;

    await s.press(off(next));

    expect(s.reactions(from)).toEqual(['Заполни: Дни']);
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'days' });
  });

  test('5б · набран минимум: «Выбрано: Пн (1 из 7)» над пределами, «✅ Пн», «След.» и «Очистить» доступны', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);

    await s.press('Пн');

    expect(s.body()).toBe(
      [...DAYS_HEAD, 'Выбрано: Пн (1 из 7)', LIMITS].join('\n'),
    );
    expect(s.labels()).toEqual([on('Пн'), ...ALL_DAYS.slice(1), ...SERVICE]);
  });

  test('5в · предел M: невыбранные «🚫», выбранные «✅» и снимаются, «Выбрано» — три подписи', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);

    await s.pressAll('Пн', 'Ср', 'Пт');

    expect(s.body()).toBe(
      [...DAYS_HEAD, 'Выбрано: Пн, Ср, Пт (3 из 7)', LIMITS].join('\n'),
    );
    expect(s.labels()).toEqual([
      on('Пн'),
      off('Вт'),
      on('Ср'),
      off('Чт'),
      on('Пт'),
      off('Сб'),
      off('Вс'),
      ...SERVICE,
    ]);
  });

  test('5в · нажатие отключённого варианта: тост «Не больше 3 — сними один из выбранных», набор и сообщение прежние', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    await s.pressAll('Пн', 'Ср', 'Пт');
    const before = s.body();
    const from = s.messenger.journal.length;

    await s.press(off('Вт'));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
    expect(s.reactions(from)).toEqual([
      'Не больше 3 — сними один из выбранных',
    ]);
    expect(s.since(from).map((entry) => entry.op)).toEqual(['answered']);
    expect(s.body()).toBe(before);
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed', 'fri'] },
    });
  });

  test('5д · «1 3 5 7» сверх предела: «Выбрано» — три подписи и «и ещё 1», шаг помечен «⚠️», «След.» отключена причиной many', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);

    await s.text('1 3 5 7');

    const lines = s.body().split('\n');
    expect(lines).toEqual([
      '←2 · ⚠️ Дни › ⚪ Срок · 1→',
      '',
      FORM_TEXTS.many(3),
      'Шаг 3/5: Дни',
      'Выбрано: Пн, Ср, Пт и ещё 1 (4 из 7)',
      LIMITS,
    ]);
    expect(s.body()).not.toContain('Invalid length');
    expect(s.labels()).toEqual([
      on('Пн'),
      off('Вт'),
      on('Ср'),
      off('Чт'),
      on('Пт'),
      off('Сб'),
      on('Вс'),
      prev,
      off(next),
      clear,
      cancel,
    ]);
    const from = s.messenger.journal.length;
    await s.press(off(next));
    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
  });

  test('5д · снятие лишнего нажатием возвращает набор в предел: «След.» доступна, прочие варианты по-прежнему «🚫»', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    await s.text('1 3 5 7');

    await s.press(on('Вс'));

    expect(s.body()).toContain('Выбрано: Пн, Ср, Пт (3 из 7)');
    expect(s.labels()).toEqual([
      on('Пн'),
      off('Вт'),
      on('Ср'),
      off('Чт'),
      on('Пт'),
      off('Сб'),
      off('Вс'),
      ...SERVICE,
    ]);
  });

  test('«След.» с выбранным набором ведёт на следующий шаг', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    await s.pressAll('Пн', 'Ср');

    await s.press(next);

    expect(s.body()).toStartWith(
      '←3 · 🔵 Срок › ⚪ Комментарий › Итог\n\nШаг 4/5: Срок',
    );
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed'] },
    });
  });
});

describe('Мастер — набор нажатием (editing): снятие и порядок', () => {
  test('повторное нажатие снимает вариант: «Выбрано» и «✅» уходят, «След.» снова отключена', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    await s.press('Пн');

    await s.press(on('Пн'));

    expect(s.body()).toBe([...DAYS_HEAD, LIMITS].join('\n'));
    expect(s.labels()).toEqual([...ALL_DAYS, prev, off(next), cancel]);
    const from = s.messenger.journal.length;
    await s.press(off(next));
    expect(s.reactions(from)).toEqual(['Заполни: Дни']);
  });

  test('значения набора — в порядке вариантов, а не в порядке нажатий', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);

    await s.pressAll('Пт', 'Пн', 'Ср');

    expect(s.body()).toContain('Выбрано: Пн, Ср, Пт (3 из 7)');
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed', 'fri'] },
    });
  });

  test('нажатие дополняет набор, а не заменяет его: второй вариант — два «✅»', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);

    await s.pressAll('Вс', 'Вт');

    expect(s.labels().filter((label) => label.startsWith('✅'))).toEqual([
      on('Вт'),
      on('Вс'),
    ]);
  });

  test('ниже минимума «След.» отключена причиной few: «Выбери хотя бы 2», при втором варианте — доступна, при снятии — снова отключена', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atTeam(s);

    await s.press('Участник 2');
    const from = s.messenger.journal.length;
    await s.press(off(next));
    expect(s.reactions(from)).toEqual([FORM_TEXTS.few(2)]);
    expect(s.reactions(from)).toEqual(['Выбери хотя бы 2']);

    await s.press('Участник 3');
    expect(s.labels()).toContain(next);
    expect(s.labels()).not.toContain(off(next));

    await s.press(on('Участник 3'));
    expect(s.labels()).toContain(off(next));
    const again = s.messenger.journal.length;
    await s.press(off(next));
    expect(s.reactions(again)).toEqual([FORM_TEXTS.few(2)]);
  });
});

describe('Мастер — набор нажатием: подпись варианта у предела кнопки', () => {
  /** Подпись кнопки варианта «Состав», первой в списке: длинная. */
  const longOption = (s: Scene) => {
    const option = s
      .latest()
      .message.options.find((o) => o.label.includes('Очень длинная'));
    if (option === undefined) throw new Error('кнопки длинного варианта нет');
    return option.label;
  };

  const graphemes = (text: string) => new Graphemes(text).list().length;

  test('запас под значок постоянный: подпись при выборе не меняется, «✅ » и «🚫 » укладываются в предел кнопки', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    const max = s.messenger.capabilities.options.label.max;
    await atTeam(s);

    const plainLabel = longOption(s);
    await s.press(plainLabel);
    const chosenLabel = longOption(s);

    expect(graphemes(LONG_LABEL)).toBeGreaterThan(max);
    expect(plainLabel).toEndWith('…');
    expect(graphemes(plainLabel)).toBeLessThanOrEqual(max - graphemes(on('')));
    expect(LONG_LABEL.startsWith(plainLabel.slice(0, -1))).toBe(true);
    expect(chosenLabel).toBe(on(plainLabel));
    expect(graphemes(chosenLabel)).toBeLessThanOrEqual(max);
    expect(LONG_LABEL.startsWith(chosenLabel.slice(2, -1))).toBe(true);
  });

  test('выбранный длинный вариант не режется стражем лимитов: сообщение доставлено, ошибок в логе нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atTeam(s);

    await s.press(longOption(s));

    expect(s.undelivered()).toEqual([]);
    expect(s.logger.records.filter((r) => r.level === 'error')).toEqual([]);
    expect(s.body()).toContain(`Выбрано: ${LONG_LABEL} (1 из 25)`);
  });
});

describe('Мастер — набор нажатием: «🚫» на канале с подписью в utf16', () => {
  /** Возможности формы канала: подпись до 64 единиц utf16; «🚫» — две единицы, «✅» — одна. */
  const utf16Shaped = () =>
    new MemoryMessenger({
      capabilities: {
        ...BASE,
        name: 'memory-utf16',
        options: { ...BASE.options, label: { max: 64, unit: 'utf16' } },
      },
    });

  test('на пределе длинный невыбранный вариант — «🚫 …» не длиннее подписи кнопки в utf16; сообщение доставлено, ошибок в логе нет', async () => {
    const s = sceneOf(utf16Shaped());
    await atTeam(s);

    await s.pressAll('Участник 2', 'Участник 3', 'Участник 4');

    expect(s.undelivered()).toEqual([]);
    expect(s.logger.records).toEqual([]);
    const blocked = s
      .labels()
      .find((label) => label.startsWith(`${VIEW_TEXTS.disabledMark} Очень`));
    expect(blocked).toBeDefined();
    expect(blocked).toEndWith('…');
    for (const label of s.labels()) {
      expect(label.length).toBeLessThanOrEqual(64);
    }
    expect(s.labels().filter((label) => label.startsWith('✅'))).toEqual([
      on('Участник 2'),
      on('Участник 3'),
      on('Участник 4'),
    ]);
  });

  test('длинный выбранный вариант в utf16: «✅ …» в пределе подписи кнопки (характеризация: «✅» — одна единица)', async () => {
    const s = sceneOf(utf16Shaped());
    await atTeam(s);
    const plain = s
      .labels()
      .find((label) => label.includes('Очень длинная')) as string;

    await s.press(plain);

    const chosen = s.labels().find((label) => label.startsWith('✅ Очень'));
    expect(chosen).toBeDefined();
    expect((chosen as string).length).toBeLessThanOrEqual(64);
    expect(s.undelivered()).toEqual([]);
  });
});

describe('Мастер — набор на узком канале (options.max = 6)', () => {
  test('7 вариантов, ничего не выбрано: страница из двух вариантов, «Ещё», навигация целиком', async () => {
    const s = sceneOf(narrow(6));

    await atDays(s);

    expect(s.labels()).toEqual([
      'Пн',
      'Вт',
      VIEW_TEXTS.more,
      prev,
      off(next),
      cancel,
    ]);
  });

  test('выбор со страницы «Ещё» остаётся в наборе: «Выбрано», «След.» доступна, кнопок не больше лимита', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);

    await s.pressAll(VIEW_TEXTS.more, VIEW_TEXTS.more, 'Пт');

    expect(s.body()).toContain('Выбрано: Пт (1 из 7)');
    expect(s.labels()).toContain(prev);
    expect(s.labels()).toContain(next);
    expect(s.labels().length).toBeLessThanOrEqual(6);
    expect(s.draft()?.form).toMatchObject({ values: { days: ['fri'] } });
    expect(s.undelivered()).toEqual([]);
  });

  test('текст «1 3» дополняет выбор страниц: «Выбрано» показывает набор целиком', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);
    await s.pressAll(VIEW_TEXTS.more, 'Ср');

    await s.text('1 3 5');

    expect(s.body()).toContain('Выбрано: Пн, Ср, Пт (3 из 7)');
    expect(s.labels().length).toBeLessThanOrEqual(6);
    expect(s.labels()).toContain(prev);
    expect(s.labels()).toContain(next);
  });

  test('25 участников: страницы и выбор не режутся — ни одной недоставки, ни ошибки в логе', async () => {
    const s = sceneOf(narrow(6));
    await atTeam(s);

    await s.pressAll(VIEW_TEXTS.more, 'Участник 3');
    await s.press(VIEW_TEXTS.more);
    await s.text('3 14');

    expect(s.body()).toContain('Выбрано: Участник 3, Участник 14 (2 из 25)');
    expect(s.labels()).toContain(next);
    for (const entry of s.since(0)) {
      if (entry.op === 'sent' || entry.op === 'edited') {
        expect(entry.message.options.length).toBeLessThanOrEqual(6);
      }
    }
    expect(s.undelivered()).toEqual([]);
    expect(s.logger.records.filter((r) => r.level === 'error')).toEqual([]);
  });
});

describe('Мастер — набор на узком канале: кнопки вариантов важнее «Очистить» (5г)', () => {
  test('после первого нажатия остаются страницы вариантов кнопками: «Очистить» убрана, «Выбрано» над пределами, не больше 6 кнопок', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);

    await s.press('Пн');

    expect(s.labels()).toEqual([
      on('Пн'),
      'Вт',
      VIEW_TEXTS.more,
      prev,
      next,
      cancel,
    ]);
    expect(s.body()).toBe(
      [...DAYS_HEAD, 'Выбрано: Пн (1 из 7)', LIMITS].join('\n'),
    );
  });

  test('«Ещё» листает страницы, выбор переживает их: «Выбрано» показывает набор целиком, навигация на каждой странице', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);

    await s.pressAll('Пн', VIEW_TEXTS.more, 'Ср', VIEW_TEXTS.more);

    expect(s.labels()).toEqual([
      'Пт',
      'Сб',
      VIEW_TEXTS.more,
      prev,
      next,
      cancel,
    ]);
    expect(s.body()).toContain('Выбрано: Пн, Ср (2 из 7)');
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed'] },
    });
    expect(s.undelivered()).toEqual([]);
  });

  test('на пределе невыбранные варианты страницы «🚫», нажатие — причина many, страница и набор прежние', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);
    await s.pressAll('Пн', VIEW_TEXTS.more, 'Ср', VIEW_TEXTS.more, 'Пт');

    expect(s.labels()).toEqual([
      on('Пт'),
      off('Сб'),
      VIEW_TEXTS.more,
      prev,
      next,
      cancel,
    ]);
    const from = s.messenger.journal.length;
    await s.press(off('Сб'));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed', 'fri'] },
    });
  });

  test('последняя страница: один вариант и «Ещё» по кругу', async () => {
    const s = sceneOf(narrow(6));
    await atDays(s);

    await s.pressAll('Пн', VIEW_TEXTS.more, VIEW_TEXTS.more, VIEW_TEXTS.more);

    expect(s.labels()).toEqual(['Вс', VIEW_TEXTS.more, prev, next, cancel]);
    await s.press(VIEW_TEXTS.more);
    expect(s.labels()).toEqual([
      on('Пн'),
      'Вт',
      VIEW_TEXTS.more,
      prev,
      next,
      cancel,
    ]);
  });
});

describe('Мастер — набор: замечание поля — причина ворот, а не текст схемы', () => {
  test('ниже минимума: первой строкой после полосы «Выбери хотя бы 2», сырого текста схемы нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atTeam(s);

    await s.press('Участник 2');

    expect(s.body().split('\n')[2]).toBe(FORM_TEXTS.few(2));
    expect(s.body()).not.toContain('Invalid length');
  });

  test('сверх предела при 25 выбранных на windowed: «Не больше 3 — …» вместо текста схемы', async () => {
    const s = sceneOf(MemoryMessenger.windowed(() => 0));
    await atTeam(s);

    await s.text(Array.from({ length: 25 }, (_, i) => String(i + 1)).join(' '));

    expect(s.body().split('\n')[2]).toBe(FORM_TEXTS.many(3));
    expect(s.body()).not.toContain('Invalid length');
  });

  test('М=1: сверх предела текстом — в шаге причина many, а не текст схемы', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atWeek(s);

    await s.text('1 2 3 4');

    expect(s.body()).toContain(FORM_TEXTS.many(3));
    expect(s.body()).not.toContain('Invalid length');
  });
});

describe('Мастер — набор на windowed (options.max = 3): номера в тексте', () => {
  const windowed = () => MemoryMessenger.windowed(() => 0);

  test('7 вариантов — только номерами в тексте с подсказкой «1 3»; кнопки — навигация', async () => {
    const s = sceneOf(windowed());

    await atDays(s);

    expect(s.body()).toStartWith(
      [
        ...DAYS_HEAD,
        LIMITS,
        ...ALL_DAYS.map((day, i) => `${i + 1}. ${day}`),
      ].join('\n'),
    );
    expect(s.body()).toContain(WIZARD_TEXTS.numbers);
    expect(s.labels()).toEqual([prev, off(next), cancel]);
  });

  test('на editing вариантов кнопками подсказки про номера нет', async () => {
    const s = sceneOf(MemoryMessenger.editing());

    await atDays(s);

    expect(s.body()).not.toContain(WIZARD_TEXTS.numbers);
  });

  test('«1 3»: «Выбрано» показывает набор, «След.» доступна, «Очистить» убрана лесенкой, нет разреза', async () => {
    const s = sceneOf(windowed());
    await atDays(s);

    await s.text('1 3');

    expect(s.body()).toStartWith(
      [...DAYS_HEAD, 'Выбрано: Пн, Ср (2 из 7)', LIMITS].join('\n'),
    );
    expect(s.labels()).toEqual([prev, next, cancel]);
    expect(s.undelivered()).toEqual([]);
    expect(s.logger.records.filter((r) => r.level === 'error')).toEqual([]);
  });

  test('сверх предела текстом: «След.» отключена причиной many', async () => {
    const s = sceneOf(windowed());
    await atDays(s);

    await s.text('1 3 5 7');
    const from = s.messenger.journal.length;
    await s.press(off(next));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
  });

  test('25 участников: страница номеров по десять, «Ещё» листает, выбор переживает страницы', async () => {
    const s = sceneOf(windowed());
    await atTeam(s);

    expect(s.labels()).toEqual([VIEW_TEXTS.more, prev, off(next)]);
    expect(s.body()).toContain(`1. ${LONG_LABEL}`);
    expect(s.body()).toContain('10. Участник 10');
    expect(s.body()).not.toContain('11. Участник 11');

    await s.text('12 15');
    await s.press(VIEW_TEXTS.more);

    expect(s.body()).toContain('11. Участник 11');
    expect(s.body()).not.toContain('10. Участник 10');
    expect(s.body()).toContain('Выбрано: Участник 12, Участник 15 (2 из 25)');
    expect(s.labels()).toContain(prev);
    expect(s.labels()).toContain(next);
    expect(s.undelivered()).toEqual([]);
  });

  test('«Выбрано» не длиннее предела: три подписи и «и ещё k» при 25 выбранных, сообщение доставлено', async () => {
    const s = sceneOf(windowed());
    await atTeam(s);
    const all = Array.from({ length: 25 }, (_, i) => String(i + 1)).join(' ');

    await s.text(all);

    expect(s.body()).toContain(
      `Выбрано: ${LONG_LABEL}, Участник 2, Участник 3 и ещё 22 (25 из 25)`,
    );
    expect(s.undelivered()).toEqual([]);
    expect(s.logger.records.filter((r) => r.level === 'error')).toEqual([]);
  });
});

describe('Мастер — набор нажатием: правка на месте и число обращений к порту', () => {
  test('editing: нажатие варианта — одна правка на месте, без нового показа и ухода', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    const step = s.latest();
    const from = s.messenger.journal.length;
    s.port.drain();

    await s.press('Пн');

    expect(s.port.drain()).toEqual(['update']);
    const [change, ...rest] = s.since(from);
    expect(change).toMatchObject({ op: 'edited', handle: step.handle });
    expect(rest.map((entry) => entry.op)).toEqual(['answered']);
  });

  test('editing: отключённый вариант не обращается к порту (тост — ответ на нажатие)', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atDays(s);
    await s.pressAll('Пн', 'Ср', 'Пт');
    s.port.drain();

    await s.press(off('Вт'));

    expect(s.port.drain()).toEqual([]);
  });

  test('канал без правки на месте: нажатие — новое сообщение шага и уход прежнего (два обращения)', async () => {
    const s = sceneOf(plain());
    await atDays(s);
    const from = s.messenger.journal.length;
    s.port.drain();

    await s.press('Пн');

    expect(s.port.drain()).toEqual(['update', 'retire']);
    expect(s.since(from).map((entry) => entry.op)).toEqual(['sent']);
    expect(s.body()).toContain('Выбрано: Пн (1 из 7)');
    expect(s.labels()).toContain(on('Пн'));
  });

  test('канал без правки на месте: отключённый вариант — только заметка с причиной, набор и шаг прежние', async () => {
    const s = sceneOf(plain());
    await atDays(s);
    await s.pressAll('Пн', 'Ср', 'Пт');
    const before = s.body();
    const from = s.messenger.journal.length;
    s.port.drain();

    await s.press(off('Вт'));

    expect(s.port.drain()).toEqual(['show']);
    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
    // У заметки кнопок нет: последнее сообщение с кнопками — прежний шаг.
    expect(s.body()).toBe(before);
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed', 'fri'] },
    });
  });

  test.each([
    ['editing', () => MemoryMessenger.editing()],
    ['windowed', () => MemoryMessenger.windowed(() => 0)],
  ] as const)(
    'текст «1 3» (%s): одно новое сообщение на ответ, прежнее уходит',
    async (_name, make) => {
      const s = sceneOf(make());
      await atDays(s);
      const from = s.messenger.journal.length;
      s.port.drain();

      await s.text('1 3');

      expect(s.port.drain()).toEqual(['retire', 'show']);
      expect(s.since(from).filter((entry) => entry.op === 'sent')).toHaveLength(
        1,
      );
      expect(s.body()).toContain('Выбрано: Пн, Ср (2 из 7)');
    },
  );
});

describe('Мастер — набор из одного поля (М=1)', () => {
  test('нажатие переключает вариант, «След.» отправляет набор в порядке вариантов', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atWeek(s);

    await s.pressAll('Ср', 'Пн');
    expect(s.labels().filter((label) => label.startsWith('✅'))).toEqual([
      on('Пн'),
      on('Ср'),
    ]);
    await s.press(next);

    expect(s.calls.sent).toEqual([
      {
        action: 'week',
        id: undefined,
        input: { days: ['mon', 'wed'] },
        expectedVersion: undefined,
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });

  test('повторное нажатие снимает вариант; пустой набор — «След.» отключена, ничего не отправлено', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atWeek(s);

    await s.pressAll('Вт', on('Вт'));

    expect(s.labels()).toEqual([...ALL_DAYS, off(next), cancel]);
    const from = s.messenger.journal.length;
    await s.press(off(next));
    expect(s.reactions(from)).toEqual(['Заполни: Дни']);
    expect(s.calls.sent).toEqual([]);
  });

  test('предел M: невыбранные «🚫», нажатие — причина many, набор прежний', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atWeek(s);
    await s.pressAll('Пн', 'Вт', 'Ср');

    expect(s.labels()).toEqual([
      on('Пн'),
      on('Вт'),
      on('Ср'),
      off('Чт'),
      off('Пт'),
      off('Сб'),
      off('Вс'),
      next,
      clear,
      cancel,
    ]);
    const from = s.messenger.journal.length;
    await s.press(off('Чт'));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
    expect(s.draft()?.form).toMatchObject({
      values: { days: ['mon', 'tue', 'wed'] },
    });
  });

  test('сверх предела текстом «1 2 3 4»: «След.» не отправляет, причина many', async () => {
    const s = sceneOf(MemoryMessenger.editing());
    await atWeek(s);

    await s.text('1 2 3 4');
    const from = s.messenger.journal.length;
    await s.press(off(next));

    expect(s.reactions(from)).toEqual([FORM_TEXTS.many(3)]);
    expect(s.calls.sent).toEqual([]);
  });
});

describe('Мастер — набор нажатием: снимок беседы и перезапуск', () => {
  test('выбор после нажатий переживает перезапуск беседы: «Выбрано», «✅», значения в форме мастера, нажатие продолжает набор', async () => {
    const messenger = MemoryMessenger.editing();
    const first = sceneOf(messenger);
    await atDays(first);
    await first.pressAll('Пн', 'Ср');
    const snapshot = first.conversation.snapshot();

    const second = sceneOf(messenger, { snapshot });

    expect(second.draft()?.form).toMatchObject({
      values: { days: ['mon', 'wed'] },
    });
    expect(second.body()).toContain('Выбрано: Пн, Ср (2 из 7)');
    await second.press(on('Пн'));
    expect(second.body()).toContain('Выбрано: Ср (1 из 7)');
    expect(second.draft()?.form).toMatchObject({ values: { days: ['wed'] } });
  });
});
