import { describe, expect, test } from 'bun:test';
import {
  AwaitingBus,
  MemoryLogger,
  testUuid,
  useTempDir,
} from 'dmg-core/testing';
import { ExampleApp } from 'dmg-core/testing/example';
import { FORM_TEXTS } from 'dmg-ui';
import { ApiAppDispatch, UiServer } from 'dmg-ui/server';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { T0 } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  LEGACY_REFS,
  type LegacySnapshotJson,
  legacyHeadSnapshot,
  legacyProdSnapshot,
  legacyReadable,
} from '../../testing/legacy-snapshot.fixture';
import { EDIT_VERSION } from '../../testing/wizard-form.fixture';
import {
  WizardAppDef,
  WizardSetDef,
  wizardAppLoaders,
  wizardAppViews,
  wizardCalls,
} from '../../testing/wizard-screen.fixture';
import { PlainText } from '../message/plain-text';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { CONVERSATION_TEXTS } from './conversation.const';
import { ConversationSnapshotSchema } from './conversation-snapshot';
import { Conversations } from './conversations';
import { MemoryConversationStore } from './memory-conversation-store';

// Снимок беседы версии 2 на узле бесед (D-UI-135, В-9, Р-20): круг посреди
// шагов с перезапуском узла (32), снимок `version: 1` из прода и снимок
// формата до версии 2 — читаются, черновик отброшен, на первом сигнале одна
// фраза (33); версия 3, мусор, черновик, который ядро не примет (34); секрет
// не попадает ни в снимок, ни в лог, ни в журнал мессенджера (35). Узел — над
// приложением «Мастер» (`testing/wizard-screen.fixture`) и общим хранилищем:
// «перезапуск» — новый узел и новый подставной мессенджер на том же хранилище.

const A = testUuid(1);
const PEER = 'peer-a';
const SENDER = 'sender-a';
const SECRET = 'mark-s35-secret';
const tmp = useTempDir('dmg-ui-conversation-snapshot-story-');

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;
type Sent = Extract<MessengerEntry, { op: 'sent' }>;

const { next, send } = WIZARD_TEXTS;

/** Тексты ответов на нажатие и новых сообщений в записях журнала по порядку. */
const reactionsOf = (entries: readonly MessengerEntry[]): string[] =>
  entries.flatMap((entry) => {
    if (entry.op === 'answered') {
      return entry.text === undefined ? [] : [entry.text];
    }
    return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
  });

const world = () => {
  const bus = new AwaitingBus();
  const example = new ExampleApp(
    { mode: 'test', dataDir: tmp().path, users: [A] },
    { bus, logger: new MemoryLogger(), clock: () => T0 },
  );
  const server = new UiServer({
    set: WizardSetDef,
    dispatch: new ApiAppDispatch(example.api),
    context: { bus, logger: new MemoryLogger() },
  });
  const store = new MemoryConversationStore();
  const calls = wizardCalls();
  let epochs = 0;
  let ids = 0;

  /** Узел бесед: новый узел на том же хранилище — «перезапуск». */
  const node = () => {
    const messenger = MemoryMessenger.editing();
    const logger = new MemoryLogger();
    const conversations = new Conversations({
      app: WizardAppDef,
      codes: wizardAppLoaders(calls),
      server,
      views: wizardAppViews(),
      observer: new MemoryUiObserver(),
      messenger,
      store,
      logger,
      people: async () => A,
      peers: async () => undefined,
      callers: example.callers,
      places: {
        place: async () => ({ locale: 'ru-RU', timeZone: 'Asia/Oral' }),
      },
      epochs: () => {
        epochs += 1;
        return `e${String(epochs).padStart(4, '0')}`;
      },
    });
    const head = () => {
      ids += 1;
      return { id: `story-${ids}`, peer: PEER, sender: SENDER };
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
      conversations.receive({
        ...head(),
        kind: 'press',
        ref,
        press: `story-p-${ids}`,
      });
    return {
      conversations,
      messenger,
      logger,
      enter: (entry: string) =>
        conversations.receive({ ...head(), kind: 'enter', entry }),
      text: (text: string) =>
        conversations.receive({ ...head(), kind: 'text', text }),
      pressRef,
      refOf,
      press: (label: string) => pressRef(refOf(label)),
      /** Записей журнала мессенджера сейчас — начало отсчёта реакции. */
      mark: () => messenger.journal.length,
      /** Реакция беседы на один сигнал: тексты ответов на нажатие и новых сообщений по порядку. */
      react: async (signal: () => Promise<void>): Promise<string[]> => {
        const from = messenger.journal.length;
        await signal();
        return reactionsOf(messenger.journal.slice(from));
      },
      /** Тексты реакции после записи `from`: ответы на нажатие и новые сообщения по порядку. */
      reactions: (from: number): string[] =>
        reactionsOf(messenger.journal.slice(from)),
      labels: () => latest().message.options.map((o) => o.label),
      body: () => PlainText.of(latest().message.text),
      lines: () => PlainText.of(latest().message.text).split('\n'),
      sent: (): Sent[] =>
        messenger.journal.filter((entry): entry is Sent => entry.op === 'sent'),
    };
  };

  return {
    store,
    calls,
    node,
    /** Записанный снимок собеседника по схеме версии 2: не по схеме — бросок. */
    saved: async () =>
      v.parse(ConversationSnapshotSchema, await store.load(PEER)),
    /** Записанный снимок как есть, без схемы. */
    raw: () => store.load(PEER),
  };
};

type Node = ReturnType<ReturnType<typeof world>['node']>;

/** Узел над снимком `raw` в хранилище. */
const nodeOn = (raw: unknown) => {
  const w = world();
  w.store.put(PEER, raw);
  return { w, n: w.node() };
};

/** Снимок прода без записи `skip`, формат версии 2, без черновика. */
const settled = (): LegacySnapshotJson => {
  const { draft, ...rest } = legacyProdSnapshot();
  return {
    ...rest,
    version: 2,
    refs: rest.refs.filter((entry) => entry.kind !== 'skip'),
  };
};

/** Снимок версии 2: живой экран «Заявка» и черновик, чью форму ядро не примет. */
const brokenForm = (form: unknown): LegacySnapshotJson => ({
  ...settled(),
  draft: { ...(legacyHeadSnapshot().draft as object), form },
});

/** Первый сигнал беседы со снимком прежней версии: фраза Р-20 и обычный ответ — дальше проверки идут без неё. */
const consumeLegacy = async (n: Node) => {
  const reaction = await n.react(() => n.text('х'));
  expect(reaction).toEqual([WIZARD_TEXTS.legacy, CONVERSATION_TEXTS.choose]);
};

describe('Снимок версии 2 — круг посреди шагов и перезапуск узла (сценарий 32)', () => {
  test('записанный снимок — версия 2; после перезапуска то же поле, введённое и ключ повтора, ввод идёт дальше и доходит до экрана одним входом', async () => {
    const w = world();
    const first = w.node();
    await first.enter('start');
    await first.press('Создать');
    await first.text('Помыть полы');
    await first.text('Срочный');
    await first.conversations.close();
    const before = await w.saved();
    const form = before.draft?.form as { requestId: string } | undefined;

    const second = w.node();
    await second.text('1 3');
    const resumed = await w.saved();
    await second.press(next);
    await second.text('12.12.2026 09:30');
    await second.press(next);

    expect(before.version).toBe(2);
    expect(before.draft).toMatchObject({
      address: {
        screen: 'wizardUi/wizard/taskRequest',
        params: { id: 'req-1' },
      },
      target: { kind: 'action', action: 'create' },
      cursor: { kind: 'field', name: 'days' },
      page: 0,
      form: {
        values: { title: 'Помыть полы', priority: 'urgent' },
        entered: ['title', 'priority'],
      },
    });
    expect(resumed.version).toBe(2);
    expect(resumed.draft).toMatchObject({
      serial: before.draft?.serial,
      cursor: { kind: 'field', name: 'days' },
      form: {
        requestId: form?.requestId,
        values: {
          title: 'Помыть полы',
          priority: 'urgent',
          days: ['mon', 'wed'],
        },
      },
    });
    expect(second.lines()).toContain('Название: Помыть полы');
    expect(second.lines()).toContain('Приоритет: Срочный');
    expect(second.lines()).toContain('Дни: Пн, Ср');
    expect(second.labels()).toContain(send);

    await second.press(send);

    expect(w.calls.sent).toMatchObject([
      {
        action: 'create',
        id: 'req-1',
        input: {
          title: 'Помыть полы',
          priority: 'urgent',
          days: ['mon', 'wed'],
          dueOn: '2026-12-12T04:30:00.000Z',
        },
      },
    ]);
    for (const node of [first, second]) {
      expect(node.logger.records).toEqual([]);
    }
  });
});

describe('Снимок версии 1 из прода — читается, черновик отброшен (сценарий 33)', () => {
  test('первый сигнал — фраза «Ввод прервался — начни заново.» заметкой, затем обычный ответ; второй сигнал — без фразы', async () => {
    const { n } = nodeOn(legacyProdSnapshot());

    const first = await n.react(() => n.text('х'));
    const second = await n.react(() => n.text('у'));

    expect(first).toEqual([WIZARD_TEXTS.legacy, CONVERSATION_TEXTS.choose]);
    expect(second).toEqual([CONVERSATION_TEXTS.choose]);
    expect(n.logger.records).toEqual([]);
  });

  test('первый сигнал — действие старого экрана: фраза до шага 1 нового мастера, экран жив, «начнём сначала» нет', async () => {
    const { w, n } = nodeOn(legacyProdSnapshot());

    await n.pressRef(LEGACY_REFS.action);

    const texts = n.sent().map((entry) => PlainText.of(entry.message.text));
    expect(texts[0]).toBe(WIZARD_TEXTS.legacy);
    expect(texts.at(-1)).toContain('Шаг 1/5 · Название');
    expect(texts).not.toContain(CONVERSATION_TEXTS.notRestored);
    const saved = await w.saved();
    expect(saved.draft).toMatchObject({
      address: {
        screen: 'wizardUi/wizard/taskRequest',
        params: { id: 'req-1' },
      },
      target: { kind: 'action', action: 'create' },
      cursor: { kind: 'field', name: 'title' },
    });
    // Номер нового мастера — после выданных прежним: старые ссылки шагов к нему не подойдут.
    expect(saved.draft?.serial).toBeGreaterThan(legacyProdSnapshot().serial);
  });

  test('после первого сигнала записан снимок версии 2: без черновика, признака и `skip`; остальное сохранено', async () => {
    const { w, n } = nodeOn(legacyProdSnapshot());
    const prod = legacyProdSnapshot();

    await consumeLegacy(n);

    const raw = await w.raw();
    const saved = await w.saved();
    expect(JSON.stringify(raw)).not.toContain('interrupted');
    expect(saved.version).toBe(2);
    expect(saved).not.toHaveProperty('draft');
    expect<unknown>(saved.refs).toStrictEqual(legacyReadable(prod.refs));
    expect(saved.person).toBe(prod.person);
    expect(saved.seen).toEqual(expect.arrayContaining(['s-1', 's-2']));
    expect(saved.notified).toEqual(prod.notified);
    expect<unknown>(saved.path).toStrictEqual(prod.path);
    expect(saved.screen?.instance).toMatchObject({
      address: {
        screen: 'wizardUi/wizard/taskRequest',
        params: { id: 'req-1' },
      },
    });
  });

  test('нажатие отброшенной `skip`: «Эта кнопка устарела.», сообщения и черновик не появились', async () => {
    const { w, n } = nodeOn(legacyProdSnapshot());
    await consumeLegacy(n);
    const sentBefore = n.sent().length;
    const from = n.mark();

    await n.pressRef(LEGACY_REFS.skip);

    expect(n.reactions(from)).toEqual([CONVERSATION_TEXTS.unknownRef]);
    expect(n.sent()).toHaveLength(sentBefore);
    expect(await w.saved()).not.toHaveProperty('draft');
  });

  test('нажатие отброшенной «Да» с входом: «Эта кнопка устарела.», действие не исполнено, в снимке такой ссылки нет', async () => {
    const { w, n } = nodeOn(legacyProdSnapshot());
    await consumeLegacy(n);
    const from = n.mark();

    await n.pressRef(LEGACY_REFS.confirm);

    expect(n.reactions(from)).toEqual([CONVERSATION_TEXTS.unknownRef]);
    expect(w.calls.sent).toEqual([]);
    const saved = await w.saved();
    expect(
      saved.refs.some((entry) => entry.kind === 'confirm' && 'input' in entry),
    ).toBe(false);
  });

  test.each([
    ['шаг выбора (`choice`)', LEGACY_REFS.choice],
    ['«Ещё» шага (`page of field`)', LEGACY_REFS.fieldPage],
  ])(
    'нажатие ссылки шага отброшенного черновика — %s: «Действие сейчас недоступно.», мастера нет',
    async (_, ref) => {
      const { w, n } = nodeOn(legacyProdSnapshot());
      await consumeLegacy(n);
      const from = n.mark();

      await n.pressRef(ref);

      expect(n.reactions(from)).toEqual([CONVERSATION_TEXTS.unavailable]);
      expect(await w.saved()).not.toHaveProperty('draft');
    },
  );

  test('перезапуск после записи: фразы нет, черновика нет, ссылки без `skip`, «skip» по-прежнему устарела', async () => {
    const { w, n } = nodeOn(legacyProdSnapshot());
    await consumeLegacy(n);
    await n.conversations.close();

    const second = w.node();
    const text = await second.react(() => second.text('у'));
    const skip = await second.react(() => second.pressRef(LEGACY_REFS.skip));

    expect(text).toEqual([CONVERSATION_TEXTS.choose]);
    expect(skip).toEqual([CONVERSATION_TEXTS.unknownRef]);
    const saved = await w.saved();
    expect(saved).not.toHaveProperty('draft');
    expect(saved.refs.some((entry) => entry.ref === LEGACY_REFS.skip)).toBe(
      false,
    );
    expect(JSON.stringify(await w.raw())).not.toContain('interrupted');
    expect(second.logger.records).toEqual([]);
  });

  test('снимок без черновика (человек стоял на виде экрана), даже с `skip`-ссылкой: фразы нет, `skip` устарела', async () => {
    const { draft, ...rest } = legacyProdSnapshot();
    const { n } = nodeOn(rest);

    const text = await n.react(() => n.text('х'));
    const skip = await n.react(() => n.pressRef(LEGACY_REFS.skip));

    expect(text).toEqual([CONVERSATION_TEXTS.choose]);
    expect(skip).toEqual([CONVERSATION_TEXTS.unknownRef]);
  });

  test('экран снимка не восстановился: фраза, затем заметка «не восстановлен» и вход home; снимок не отвергнут', async () => {
    const raw = legacyProdSnapshot();
    raw.screen = {
      ...raw.screen,
      instance: {
        address: { screen: 'wizardUi/wizard/removed', params: {} },
        state: null,
        revision: 1,
      },
    };
    const { w, n } = nodeOn(raw);

    await n.pressRef(LEGACY_REFS.action);

    const texts = n.sent().map((entry) => PlainText.of(entry.message.text));
    expect(texts.slice(0, 2)).toEqual([
      WIZARD_TEXTS.legacy,
      CONVERSATION_TEXTS.notRestored,
    ]);
    expect(n.logger.records).toEqual([]);
    expect(await w.saved()).not.toHaveProperty('draft');
  });
});

describe('Снимок формата до версии 2 (тоже `version: 1`, черновик мастера) — читается так же', () => {
  test('черновик отброшен вместе с негодной формой: фраза один раз; ссылка шага мастера — «Действие сейчас недоступно.»; записан снимок версии 2 без черновика', async () => {
    const { w, n } = nodeOn(legacyHeadSnapshot());

    const first = await n.react(() => n.text('х'));
    const second = await n.react(() => n.text('у'));
    const third = await n.react(() => n.pressRef(LEGACY_REFS.wizard));

    expect(first).toEqual([WIZARD_TEXTS.legacy, CONVERSATION_TEXTS.choose]);
    expect(second).toEqual([CONVERSATION_TEXTS.choose]);
    expect(third).toEqual([CONVERSATION_TEXTS.unavailable]);
    const saved = await w.saved();
    expect(saved.version).toBe(2);
    expect(saved).not.toHaveProperty('draft');
    expect(n.logger.records).toEqual([]);
  });

  test('«Ещё» шага из снимка того же формата — «Действие сейчас недоступно.»', async () => {
    const { n } = nodeOn(legacyHeadSnapshot());
    await consumeLegacy(n);
    const from = n.mark();

    await n.pressRef(LEGACY_REFS.headFieldPage);

    expect(n.reactions(from)).toEqual([CONVERSATION_TEXTS.unavailable]);
  });
});

describe('Снимок не по схеме — беседа заново; черновик, который ядро не примет, — только сброс (сценарий 34)', () => {
  test.each([
    ['version: 3 при остальном по схеме', { ...settled(), version: 3 }],
    [
      'version: 1 с частью не по схеме',
      { ...legacyProdSnapshot(), serial: -1 },
    ],
    [
      'version: 2 с черновиком прежнего формата (без адреса, формы и курсора)',
      { ...settled(), draft: legacyProdSnapshot().draft },
    ],
    ['строка', 'снимок'],
    ['null', null],
  ])('%s: warn без данных, беседа с начала, фразы нет', async (_, raw) => {
    const { w, n } = nodeOn(raw);

    await n.text('х');

    expect(n.logger.records).toEqual([
      {
        level: 'warn',
        source: 'chat-ui',
        message: CONVERSATION_TEXTS.badSnapshot,
        meta: { messenger: 'memory-editing' },
      },
    ]);
    const texts = n.sent().map((entry) => PlainText.of(entry.message.text));
    expect(texts).toEqual(['Заявка']);
    const saved = await w.saved();
    expect(saved.version).toBe(2);
    expect(saved.refs.map((entry) => entry.kind)).not.toContain('choice');
  });

  test.each([
    ['form: { form: 9 } — чужая версия формы', { form: 9 }],
    ['form: {} — пустой объект', {}],
    [
      'form: { form: 1 } — версия та, полей нет',
      { form: 1, requestId: 'form-x' },
    ],
  ])(
    'черновик с %s: сброшен с фразой один раз, экран и ссылки живы, снимок не отвергнут',
    async (_, form) => {
      const { w, n } = nodeOn(brokenForm(form));

      const first = await n.react(() => n.text('х'));
      const second = await n.react(() => n.text('у'));

      expect(first).toEqual([WIZARD_TEXTS.legacy, CONVERSATION_TEXTS.choose]);
      expect(second).toEqual([CONVERSATION_TEXTS.choose]);
      expect(n.logger.records).toEqual([]);
      const saved = await w.saved();
      expect(saved).not.toHaveProperty('draft');
      expect<unknown>(saved.refs).toStrictEqual(settled().refs);
      expect(saved.screen?.instance).toMatchObject({
        address: {
          screen: 'wizardUi/wizard/taskRequest',
          params: { id: 'req-1' },
        },
      });
    },
  );

  test('черновик с негодной формой: нажатие его шага — фраза, затем «Действие сейчас недоступно.»; перезапуск после записи — фразы нет', async () => {
    const { w, n } = nodeOn(brokenForm({ form: 9 }));

    const first = await n.react(() => n.pressRef(LEGACY_REFS.choice));
    await n.conversations.close();
    const second = w.node();
    const again = await second.react(() => second.text('х'));

    expect(first).toEqual([
      WIZARD_TEXTS.legacy,
      CONVERSATION_TEXTS.unavailable,
    ]);
    expect(again).toEqual([CONVERSATION_TEXTS.choose]);
  });

  test('подложенный признак `interrupted: true` при version: 2 — фразы нет', async () => {
    const { n } = nodeOn({ ...settled(), interrupted: true });

    const from = n.mark();
    await n.text('х');

    expect(n.reactions(from)).toEqual([CONVERSATION_TEXTS.choose]);
  });
});

describe('Секрет не покидает беседу (сценарий 35)', () => {
  /** Всё, что узел мог записать или показать: снимок, лог и журнал мессенджера. */
  const leaks = async (w: ReturnType<typeof world>, n: Node) =>
    JSON.stringify({
      snapshot: await w.raw(),
      log: n.logger.records,
      journal: n.messenger.journal,
    });

  test('секрет в шаге правки: нет в снимке, логе и журнале мессенджера; итог — «Код доступа: задано»', async () => {
    const w = world();
    const n = w.node();
    await n.enter('record');
    await n.press('Сохранить');
    await n.text('Новое название');
    for (let step = 0; step < 4; step += 1) await n.press(next);

    await n.text(SECRET);

    expect(n.body()).toContain('Код доступа: задано');
    expect(n.labels()).toContain(send);
    expect(await leaks(w, n)).not.toContain(SECRET);
    expect(w.calls.sent).toEqual([]);
  });

  test('секрет при создании: после перезапуска пуст — «Отправить» не готова («Заполните: Пин»), вызова нет; снимок и журнал чисты', async () => {
    const w = world();
    const first = w.node();
    await first.enter('record');
    await first.press('Напомнить');
    await first.press('Да');
    await first.text('31.12.2026');
    await first.text(SECRET);
    expect(first.body()).toContain('Пин: задано');
    expect(first.labels()).toContain(send);
    const sendRef = first.refOf(send);
    await first.conversations.close();

    const second = w.node();
    const from = second.mark();
    await second.pressRef(sendRef);

    expect(second.reactions(from)).toEqual([`${FORM_TEXTS.required}: Пин`]);
    expect(await leaks(w, first)).not.toContain(SECRET);
    expect(await leaks(w, second)).not.toContain(SECRET);
    expect(w.calls.sent).toEqual([]);
  });
});

describe('Секрет после перезапуска (D-UI-136)', () => {
  /** Всё, что узел мог записать или показать: снимок, лог и журнал мессенджера. */
  const leaks = async (w: ReturnType<typeof world>, n: Node) =>
    JSON.stringify({
      snapshot: await w.raw(),
      log: n.logger.records,
      journal: n.messenger.journal,
    });

  /** «Править» заявки req-1: название изменено, код доступа введён, мастер на итоге. */
  const editWithSecret = async (n: Node) => {
    await n.enter('start');
    await n.press('Править');
    await n.text('Новое название');
    for (let step = 0; step < 4; step += 1) await n.press(next);
    await n.text(SECRET);
  };

  test('необязательный секрет в правке: перезапуск между вводом и «✅ Отправить» — отказ «Введи заново: Код доступа», курсор на поле, вызова нет', async () => {
    const w = world();
    const first = w.node();
    await editWithSecret(first);
    expect(first.lines()).toContain('✏️ Код доступа: задано');
    const sendRef = first.refOf(send);
    await first.conversations.close();

    const second = w.node();
    const from = second.mark();
    await second.pressRef(sendRef);

    expect(second.reactions(from)).toEqual([FORM_TEXTS.reenter('Код доступа')]);
    expect(w.calls.sent).toEqual([]);
    expect((await w.saved()).draft?.cursor).toEqual({
      kind: 'field',
      name: 'accessCode',
    });
    expect(await leaks(w, first)).not.toContain(SECRET);
    expect(await leaks(w, second)).not.toContain(SECRET);
  });

  test('после отказа секрет введён заново: «✅ Отправить» доступна, вызов — со значением секрета и прежним вводом', async () => {
    const w = world();
    const first = w.node();
    await editWithSecret(first);
    const sendRef = first.refOf(send);
    await first.conversations.close();
    const second = w.node();
    await second.pressRef(sendRef);

    await second.text(SECRET);

    expect(second.labels()).toContain(send);
    await second.press(send);
    expect(w.calls.sent).toMatchObject([
      {
        action: 'edit',
        id: 'req-1',
        expectedVersion: EDIT_VERSION,
        input: { title: 'Новое название', accessCode: SECRET },
      },
    ]);
    expect(await leaks(w, second)).not.toContain(SECRET);
  });

  test('секрет введён и перезапуска не было: отправка идёт без отказа (характеризация)', async () => {
    const w = world();
    const n = w.node();
    await editWithSecret(n);

    await n.press(send);

    expect(w.calls.sent).toMatchObject([
      { action: 'edit', input: { accessCode: SECRET } },
    ]);
  });
});

describe('Признак секрета: Def сменился между записью снимка и восстановлением (D-UI-136)', () => {
  const PLAIN = 'plain-text-mark-s6';

  const FormShape = v.looseObject({
    fields: v.array(v.looseObject({ name: v.string() })),
    values: v.record(v.string(), v.unknown()),
    entered: v.array(v.string()),
  });

  /** Снимок с мастером «Править» заявки req-1, на поле «Приоритет»; форму правит `tamper`. */
  const withTamperedForm = async (
    tamper: (form: v.InferOutput<typeof FormShape>) => unknown,
  ) => {
    const w = world();
    const first = w.node();
    await first.enter('start');
    await first.press('Править');
    await first.text('Новое название');
    await first.conversations.close();
    const saved = await w.saved();
    const form = v.parse(FormShape, saved.draft?.form);
    w.store.put(PEER, {
      ...saved,
      draft: { ...saved.draft, form: tamper(form) },
    });
    return { w, n: w.node() };
  };

  test.each([
    [
      'в снимке поле «Код доступа» не секрет (в Def — секрет): значение лежит открытым',
      (form: v.InferOutput<typeof FormShape>) => ({
        ...form,
        fields: form.fields.map((field) => {
          if (field.name !== 'accessCode') return field;
          const { secret, ...open } = field;
          return open;
        }),
        values: { ...form.values, accessCode: PLAIN },
        entered: [...form.entered, 'accessCode'],
      }),
    ],
    [
      'в снимке поле «Комментарий» — секрет (в Def — обычное)',
      (form: v.InferOutput<typeof FormShape>) => ({
        ...form,
        fields: form.fields.map((field) =>
          field.name === 'comment' ? { ...field, secret: true } : field,
        ),
      }),
    ],
    [
      'в снимке поле, которого нет в схеме входа',
      (form: v.InferOutput<typeof FormShape>) => ({
        ...form,
        fields: [
          ...form.fields,
          { name: 'ghost', label: 'Призрак', kind: 'string', optional: true },
        ],
      }),
    ],
  ])(
    '%s: черновик сброшен фразой о прерванном вводе один раз, секрета нет ни в снимке, ни в журнале, экран жив',
    async (_, tamper) => {
      const { w, n } = await withTamperedForm(tamper);

      const first = await n.react(() => n.text(PLAIN));
      const second = await n.react(() => n.text('у'));

      expect(first).toEqual([WIZARD_TEXTS.legacy, CONVERSATION_TEXTS.choose]);
      expect(second).toEqual([CONVERSATION_TEXTS.choose]);
      expect(await w.saved()).not.toHaveProperty('draft');
      expect(JSON.stringify(await w.raw())).not.toContain(PLAIN);
      expect(JSON.stringify(n.messenger.journal)).not.toContain(
        `Сейчас: ${PLAIN}`,
      );
      expect(n.logger.records).toEqual([]);
    },
  );

  test('признаки в снимке и в Def совпадают: черновик восстановлен, ввод идёт дальше (характеризация)', async () => {
    const { n } = await withTamperedForm((form) => form);

    const reaction = await n.react(() => n.text('Срочный'));

    expect(reaction).not.toContain(WIZARD_TEXTS.legacy);
    expect(n.lines()[1]).toContain('Шаг 3/6 · Дни');
  });
});
