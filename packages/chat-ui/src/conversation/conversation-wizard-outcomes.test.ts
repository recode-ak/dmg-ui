import { describe, expect, test } from 'bun:test';
import {
  CoreErrors,
  type DomainError,
  ErrorDef,
  ErrorText,
  err,
  ok,
  Trace,
} from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, TaskErrors } from 'dmg-core/testing/example';
import {
  ActionInput,
  type ActRequest,
  type Address,
  FORM_TEXTS,
  type OpenOptions,
  type RefreshSignal,
  type ScreenInstance,
  ScreenRuntime,
} from 'dmg-ui';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger, type MessengerEntry } from '../../testing';
import {
  CreateInput,
  EDIT_VERSION,
  TEXTS,
} from '../../testing/wizard-form.fixture';
import {
  RECORD_CAUGHT,
  RECORD_TASK,
  type RecordWorld,
  recordAnswer,
  recordWorld,
  WizardAppDef,
  WizardSetDef,
  wizardCalls,
  wizardLoaders,
  wizardViews,
} from '../../testing/wizard-screen.fixture';
import { DIALOG_CHANNEL } from '../dialog/dialog-channel.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { VIEW_TEXTS } from '../view/view.const';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { Conversation } from './conversation';
import { CONVERSATION_TEXTS } from './conversation.const';
import type { ConversationSnapshot } from './conversation.types';

// Вызов действия мастером и исходы сервера (D-UI-136):
// UC получает вход формы, `requestId` мастера и версию правки; сетевой отказ
// и бросок мастера не снимают, повтор идёт с тем же ключом; двойное нажатие
// даёт одну запись; отказы сервера (`rejected`, `refused` с полем и без)
// ложатся на форму и возвращают к полю или итогу, введённое цело;
// конфликт версий обновляет экран и нетронутые поля; подтверждение хранит в
// ссылках номер мастера, а не вход; ревизия экрана ушла при том же номере
// экрана (действие без полей, подписка) — ввод цел, путь конфликта версий.
// Экран «Запись» (`testing/wizard-screen.fixture`): UC `completeTask` — её
// «сервер»; тест держит ключи форм (`form-N`) отдельно от ключей сигналов
// (`r-N`), чтобы след вызова читался однозначно.

const A = testUuid(1);
const PEER = 'peer-a';

const MESSENGERS = [
  ['editing', () => MemoryMessenger.editing()],
  ['windowed', () => MemoryMessenger.windowed(() => 0)],
] as const;

type Shown = Extract<MessengerEntry, { op: 'sent' | 'edited' }>;

const { next, send } = WIZARD_TEXTS;

/** Данные формы мастера в снимке: нужен только ключ повтора. */
type FormJsonLike = { readonly requestId: string };

/**
 * Исполнитель, которому тест подменяет запрос действия на пути к серверу:
 * форма канала проверила вход схемой, а сервер видит другое (его проверка
 * расходится с клиентской) или недоступен. Без подмены — прозрачен.
 */
class TamperedRuntime extends ScreenRuntime {
  tamper: ((request: ActRequest) => ActRequest) | undefined;

  override async open(
    address: Address,
    options: OpenOptions,
  ): Promise<ScreenInstance> {
    return this.wrapped(await super.open(address, options));
  }

  override async restore(json: unknown, options: OpenOptions) {
    const restored = await super.restore(json, options);
    return restored.ok ? ok(this.wrapped(restored.value)) : restored;
  }

  private wrapped(instance: ScreenInstance): ScreenInstance {
    return new Proxy(instance, {
      get: (target, key) => {
        if (key === 'act') {
          return (request: ActRequest) =>
            target.act(this.tamper?.(request) ?? request);
        }
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }
}

/** Сигнал перечитывания: ревизия показанного экрана уходит вперёд. */
const refreshSignal = (eventId: string): RefreshSignal => ({
  event: 'taskCreated',
  eventId,
  trace: Trace.fromEvent({ eventId, correlationId: eventId }).toJSON(),
});

/** Беседа на исполнителе с заглушками: ключи форм — `form-N`, ключи сигналов — `r-N`. */
const sceneOf = (
  messenger: MemoryMessenger = MemoryMessenger.editing(),
  views = wizardViews(),
  /** Зовётся на каждом сборе контекста; бросок — сбой чтения. */
  onContext: () => void = () => {},
  snapshot?: ConversationSnapshot,
) => {
  const world: RecordWorld = recordWorld();
  const calls = wizardCalls();
  const logger = new MemoryLogger();
  const codes = wizardLoaders(calls, world);
  const kit = new RuntimeKit(codes);
  kit.ucs.answer(CompleteTaskUcDef, recordAnswer(world));
  const runtime = new TamperedRuntime({
    set: WizardSetDef,
    codes,
    ucs: kit.ucs,
    refresh: kit.refresh,
    observer: kit.observer,
    faults: (fault) => kit.faults.push(fault),
  });
  let requests = 0;
  let epochs = 0;
  let forms = 0;
  // Поднятая беседа помнит принятые сигналы: её ключи не повторяют прежние.
  let ids = snapshot === undefined ? 0 : 1000;
  const spec = {
    app: WizardAppDef,
    runtime,
    actions: kit.actions,
    contexts: {
      context: async () => {
        onContext();
        return testRenderContext;
      },
    },
    traces: new DialogTraces(() => {
      requests += 1;
      return `r-${requests}`;
    }),
    views,
    messenger,
    logger,
    peer: PEER,
    person: A,
    home: 'start',
    requestIds: () => {
      forms += 1;
      return `form-${forms}`;
    },
    epochs: () => {
      epochs += 1;
      return `ep${String(epochs).padStart(3, '0')}`;
    },
  };
  const conversation = new Conversation(spec, snapshot);
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: PEER, sender: 'sender-a' };
  };
  const shown = (): Shown[] =>
    messenger.journal.filter(
      (entry): entry is Shown => entry.op === 'sent' || entry.op === 'edited',
    );
  /** Последнее показанное сообщение с кнопками: шаг, итог, подтверждение или вид. */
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
    conversation.receive({ ...head(), kind: 'press', ref, press: `p-${ids}` });
  const press = (label: string) => pressRef(refOf(label));
  const body = () => PlainText.of(latest().message.text);
  return {
    world,
    calls,
    logger,
    messenger,
    kit,
    runtime,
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
    body,
    /** Непустые строки последнего сообщения с кнопками; пустую после полосы проверяет `wizard-replies.test.ts`. */
    lines: () =>
      body()
        .split('\n')
        .filter((line) => line !== ''),
    labels: () => latest().message.options.map((o) => o.label),
    /** Тексты реакции беседы после записи `from`: ответы на нажатие и новые сообщения. */
    reactions: (from: number): string[] =>
      messenger.journal.slice(from).flatMap((entry) => {
        if (entry.op === 'answered') {
          return entry.text === undefined ? [] : [entry.text];
        }
        return entry.op === 'sent' ? [PlainText.of(entry.message.text)] : [];
      }),
    /** Мастер беседы в снимке: курсор, номер и форма. */
    draft: () => conversation.snapshot().draft,
    /** Ключ повтора мастера — из его формы в снимке. */
    formId: () => {
      const form = conversation.snapshot().draft?.form as
        | FormJsonLike
        | undefined;
      if (form === undefined) throw new Error('мастера нет');
      return form.requestId;
    },
    /** Ключи повтора вызовов UC по порядку; у вызова по событию ключа нет. */
    requestIds: () =>
      kit.ucs.calls.map((call) =>
        'requestId' in call ? call.requestId : undefined,
      ),
    /** Id запроса последнего сигнала — цепочка следа вызова. */
    signalId: () => `r-${requests}`,
    /** Ревизия показанного экрана. */
    revision: () => conversation.screen()?.revision,
  };
};

type Scene = ReturnType<typeof sceneOf>;

/** Заполнение «Подать» с первого шага: пять полей, итог. */
const fillCreate = async (s: Scene) => {
  await s.text('Помыть полы');
  await s.text('Срочный');
  await s.text('1 3');
  await s.press(next);
  await s.text('12.12.2026 09:30');
  await s.press(next);
};

/** «Подать» заполнена, мастер на итоге. */
const createToSummary = async (s: Scene) => {
  await s.enter('record');
  await s.open('Подать');
  await fillCreate(s);
};

/** «Сохранить»: название изменено, шесть шагов пройдены «След.», мастер на итоге. */
const editToSummary = async (s: Scene) => {
  await s.enter('record');
  await s.open('Сохранить');
  await s.text('Новое название');
  for (let step = 0; step < 5; step += 1) await s.press(next);
};

/** «Напомнить»: булево, дата и секрет введены, мастер на итоге. */
const remindToSummary = async (s: Scene) => {
  await s.enter('record');
  await s.open('Напомнить');
  await s.press('Да');
  await s.text('31.12.2026');
  await s.text('pin-secret-77');
};

describe('Мастер — вызов действия: ключ повтора, версия, след', () => {
  test('правка: UC получает версию записи и ключ повтора мастера, вход формы доходит до экрана', async () => {
    const s = sceneOf();
    await editToSummary(s);

    await s.press(send);

    expect(s.kit.ucs.calls).toHaveLength(1);
    expect(s.kit.ucs.calls[0]).toMatchObject({
      uc: 'completeTask',
      requestId: 'form-1',
      input: { taskId: RECORD_TASK, expectedVersion: EDIT_VERSION },
    });
    expect(s.calls.sent).toMatchObject([
      {
        action: 'save',
        expectedVersion: EDIT_VERSION,
        input: { title: 'Новое название' },
      },
    ]);
  });

  test('создание: версии нет, вход формы доходит до экрана как собран', async () => {
    const s = sceneOf();
    await createToSummary(s);

    await s.press(send);

    expect(s.kit.ucs.calls).toHaveLength(1);
    expect(s.kit.ucs.calls[0]).toMatchObject({ requestId: 'form-1' });
    expect(s.kit.ucs.calls[0]?.input).not.toHaveProperty('expectedVersion');
    expect(s.calls.sent).toMatchObject([
      {
        action: 'file',
        input: {
          title: 'Помыть полы',
          priority: 'urgent',
          days: ['mon', 'wed'],
          dueOn: '2026-12-12T04:30:00.000Z',
        },
      },
    ]);
    expect(s.calls.sent[0]?.expectedVersion).toBeUndefined();
  });

  test('след вызова: причина — запрос мастера, цепочка — сигнал «✅ Отправить», канал диалога', async () => {
    const s = sceneOf();
    await createToSummary(s);

    await s.press(send);

    const acted = s.kit.observer.records
      .filter((record) => record.kind === 'acted')
      .at(-1);
    expect(acted?.trace).toMatchObject({
      cause: { kind: 'request', requestId: 'form-1' },
      correlationId: s.signalId(),
      channel: { name: DIALOG_CHANNEL },
    });
    expect(s.signalId()).not.toBe('form-1');
  });

  test('после успеха новый ввод — новая форма с новым ключом повтора', async () => {
    const s = sceneOf();
    await createToSummary(s);
    await s.press(send);
    expect(s.draft()).toBeUndefined();

    await s.open('Подать');
    await fillCreate(s);
    await s.press(send);

    expect(s.requestIds()).toEqual(['form-1', 'form-2']);
  });
});

describe('Мастер — сбой при отправке и двойное нажатие', () => {
  test('сеть недоступна (порт UC бросил): мастер на итоге, ввод цел, повтор идёт с тем же ключом', async () => {
    const s = sceneOf();
    s.kit.ucs.answer(CompleteTaskUcDef, () => {
      throw new Error('net-mark-q7');
    });
    await createToSummary(s);
    const form = s.formId();

    await s.press(send);

    const failed = s.lines();
    expect(failed[1]).toBe('Итог');
    expect(failed[2]).toBe(
      `${ErrorText.of(CoreErrors.SERVER_INTERNAL.make()).summary}. ${FORM_TEXTS.unsure} ${CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel)}`,
    );
    expect(failed).toContain('Название: Помыть полы');
    expect(s.labels()).toContain(send);
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
    expect(s.calls.sent).toEqual([]);

    s.kit.ucs.answer(CompleteTaskUcDef, recordAnswer(s.world));
    await s.press(send);

    expect(s.requestIds()).toEqual([form, form]);
    expect(s.calls.sent).toHaveLength(1);
    expect(s.draft()).toBeUndefined();
    expect(JSON.stringify(s.messenger.journal)).not.toContain('net-mark-q7');
  });

  test('бросок исполнителя при отправке: сигнал падает, мастер и ввод на месте, повтор идёт с тем же ключом', async () => {
    const s = sceneOf();
    await createToSummary(s);
    const before = s.draft();
    s.runtime.tamper = () => {
      throw new Error('net-mark-q7');
    };

    await expect(s.press(send)).rejects.toThrow('net-mark-q7');

    expect(s.draft()).toEqual(before);
    s.runtime.tamper = undefined;

    await s.press(send);

    expect(s.requestIds()).toEqual(['form-1']);
    expect(s.calls.sent).toHaveLength(1);
    expect(s.draft()).toBeUndefined();
  });

  test('двойное нажатие «✅ Отправить»: одна запись, второй сигнал — «Действие сейчас недоступно.»', async () => {
    const s = sceneOf();
    await createToSummary(s);
    const sendRef = s.refOf(send);
    const release = s.kit.ucs.hold(CompleteTaskUcDef);
    const from = s.messenger.journal.length;

    const first = s.pressRef(sendRef);
    const second = s.pressRef(sendRef);
    release(ok({}));
    await Promise.all([first, second]);

    expect(s.kit.ucs.calls).toHaveLength(1);
    expect(s.calls.sent).toHaveLength(1);
    expect(s.reactions(from)).toEqual([CONVERSATION_TEXTS.unavailable]);
    expect(s.draft()).toBeUndefined();
  });
});

describe('Мастер — ревизия экрана ушла, номер экрана прежний (D-UI-136)', () => {
  /** «Сохранить»: название изменено, итог; ссылки «Обновить» и «✅ Отправить» взяты заранее. */
  const summaryWithLinks = async (s: Scene) => {
    await s.enter('record');
    const refresh = s.refOf('Обновить');
    await s.open('Сохранить');
    await s.text('Новое название');
    for (let step = 0; step < 5; step += 1) await s.press(next);
    return { refresh, sendRef: s.refOf(send) };
  };

  test('действие без полей того же экрана (stayed): «✅ Отправить» не теряет ввод — заметка «Данные изменились…», итог, мастер жив на новой ревизии', async () => {
    const s = sceneOf();
    const { refresh, sendRef } = await summaryWithLinks(s);
    const serial = s.conversation.snapshot().screen?.serial;
    const before = s.revision() ?? 0;
    await s.pressRef(refresh);
    expect(s.revision()).toBe(before + 1);
    expect(s.conversation.snapshot().screen?.serial).toBe(serial);
    const from = s.messenger.journal.length;

    await s.pressRef(sendRef);

    expect(s.reactions(from)).toContain(FORM_TEXTS.conflict);
    expect(s.reactions(from)).not.toContain(CONVERSATION_TEXTS.stale);
    expect(s.lines()[1]).toBe('Итог');
    expect(s.lines()).toContain('✏️ Название: Новое название');
    expect(s.draft()).toMatchObject({
      screen: serial,
      cursor: { kind: 'summary' },
      target: { kind: 'action', action: 'save', revision: s.revision() },
    });
    expect(s.kit.ucs.calls).toEqual([]);
    expect(s.calls.sent).toEqual([]);
  });

  test('после заметки «✅ Отправить» отправляет: прежний ключ повтора, ревизия — нынешняя, ввод цел', async () => {
    const s = sceneOf();
    const { refresh, sendRef } = await summaryWithLinks(s);
    const form = s.formId();
    await s.pressRef(refresh);
    await s.pressRef(sendRef);

    await s.press(send);

    expect(s.requestIds()).toEqual([form]);
    expect(s.calls.sent).toMatchObject([
      {
        action: 'save',
        expectedVersion: EDIT_VERSION,
        input: { title: 'Новое название' },
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });

  test('перечитывание по подписке, значение на сервере изменилось: заметка, шаг первого изменившегося поля со свежим значением, введённое цело, мастер жив', async () => {
    const s = sceneOf();
    await editToSummary(s);
    const sendRef = s.refOf(send);
    s.world.record = {
      ...s.world.record,
      dueOn: '2026-12-20T04:30:00.000Z',
    };
    s.kit.refresh.emit(refreshSignal('e-1'));
    await s.conversation.settled();
    const from = s.messenger.journal.length;

    await s.pressRef(sendRef);

    expect(s.reactions(from)).toContain(FORM_TEXTS.conflict);
    expect(s.reactions(from)).not.toContain(CONVERSATION_TEXTS.stale);
    const lines = s.lines();
    expect(lines[0]).toContain('🔵 Срок');
    expect(lines[1]).toBe('Шаг 4/6: Срок');
    expect(lines[2]).toBe('Сейчас: 20.12.2026 09:30');
    expect(s.draft()).toMatchObject({
      cursor: { kind: 'field', name: 'dueOn' },
      form: { values: { title: 'Новое название' } },
      target: { revision: s.revision() },
    });
    expect(s.kit.ucs.calls).toEqual([]);
    expect(s.calls.sent).toEqual([]);
  });
});

describe('Мастер — локальное действие после перечитывания (D-UI-136)', () => {
  test('ревизия экрана ушла у локального действия: заметка конфликта, мастер жив на новой ревизии, «Экран обновился.» нет', async () => {
    const s = sceneOf();
    await s.enter('extra');
    await s.open('Заметка');
    const serial = s.conversation.snapshot().screen?.serial;
    // Вид не меняется, но черновик над экраном есть: перечитывание идёт
    // прежним показом, ревизию мастер сверяет сам (`drafts`, D-UI-175).
    s.kit.refresh.emit(refreshSignal('e-1'));
    await s.conversation.settled();
    const from = s.messenger.journal.length;

    await s.text('Помыть полы');

    expect(s.reactions(from)).toContain(FORM_TEXTS.conflict);
    expect(s.reactions(from)).not.toContain(CONVERSATION_TEXTS.stale);
    expect(s.lines()[0]).toBe('Введи: Заметка');
    expect(s.draft()).toMatchObject({
      screen: serial,
      cursor: { kind: 'field', name: 'memo' },
      target: { kind: 'local', local: 'note', revision: s.revision() },
    });
  });
});

describe('Мастер — действие с подтверждением', () => {
  test('«✅ Отправить» ведёт к подтверждению: вызова нет, в ссылках номер мастера, а не вход и секрет', async () => {
    const s = sceneOf();
    await remindToSummary(s);
    const serial = s.draft()?.serial;

    await s.press(send);

    expect(s.body()).toBe(
      'Отправить напоминание?\n\nАдресат получит его сразу.',
    );
    expect(s.labels()).toEqual([VIEW_TEXTS.yes, VIEW_TEXTS.no]);
    expect(s.kit.ucs.calls).toEqual([]);
    const snapshot = s.conversation.snapshot();
    const entries = snapshot.refs.filter((entry) => entry.kind === 'confirm');
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry).toMatchObject({ action: 'remind', draft: serial });
      expect(Object.keys(entry)).not.toContain('input');
    }
    expect(JSON.stringify(snapshot)).not.toContain('pin-secret-77');
    expect(JSON.stringify(s.logger.records)).not.toContain('pin-secret-77');
  });

  test('«Да» — отправка с тем же ключом повтора, секрет доходит до экрана, мастер отброшен', async () => {
    const s = sceneOf();
    await remindToSummary(s);
    const form = s.formId();
    await s.press(send);

    await s.press(VIEW_TEXTS.yes);

    expect(s.kit.ucs.calls).toHaveLength(1);
    expect(s.kit.ucs.calls[0]).toMatchObject({ requestId: form });
    expect(s.calls.sent).toMatchObject([
      {
        action: 'remind',
        input: { urgent: true, remindOn: '2026-12-31', pin: 'pin-secret-77' },
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });

  test('«Нет» — обратно на итог: мастер и ввод целы, вызова нет; новая отправка снова спрашивает', async () => {
    const s = sceneOf();
    await remindToSummary(s);
    const form = s.formId();
    await s.press(send);

    await s.press(VIEW_TEXTS.no);

    const lines = s.lines();
    expect(lines[1]).toBe('Итог');
    expect(lines).toContain('Пин: задано');
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
    expect(s.formId()).toBe(form);
    expect(s.kit.ucs.calls).toEqual([]);

    await s.press(send);
    expect(s.labels()).toEqual([VIEW_TEXTS.yes, VIEW_TEXTS.no]);
    await s.press(VIEW_TEXTS.yes);

    expect(s.requestIds()).toEqual([form]);
  });
});

describe.each(MESSENGERS)('Мастер — отказ сервера (%s)', (_name, make) => {
  /** Замечание сервера на вход без поля: то, что проверка входа говорит о `null`. */
  const nullRejection = (): string => {
    const checked = new ActionInput(CreateInput).check(null);
    const text = checked.ok ? undefined : checked.error.issues[0]?.text;
    if (text === undefined) throw new Error('проверка приняла null');
    return text;
  };

  test('rejected с полем: шаг поля, замечание первой строкой после полосы, ⚠️ в полосе, вызова UC нет', async () => {
    const s = sceneOf(make());
    await createToSummary(s);
    s.runtime.tamper = (request) => ({
      ...request,
      input: { ...(request.input as object), title: 'x'.repeat(81) },
    });

    await s.press(send);

    const lines = s.lines();
    expect(lines[0]).toContain('⚠️ Название');
    expect(lines[1]).toBe(TEXTS.titleMax);
    expect(lines[2]).toBe('Шаг 1/5: Название');
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'title' });
    expect(s.kit.ucs.calls).toEqual([]);
  });

  test('rejected без поля: итог с замечанием формы, значения целы, «✅ Отправить» доступна', async () => {
    const s = sceneOf(make());
    await createToSummary(s);
    s.runtime.tamper = (request) => ({ ...request, input: null });

    await s.press(send);

    const lines = s.lines();
    expect(lines[1]).toBe('Итог');
    expect(lines[2]).toBe(nullRejection());
    expect(lines).toContain('Название: Помыть полы');
    expect(s.labels()).toContain(send);
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
    expect(s.kit.ucs.calls).toEqual([]);
  });

  test('refused с полем из catches: шаг поля, замечание — текст отказа, ⚠️ в полосе, значение цело', async () => {
    const s = sceneOf(make());
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );
    await createToSummary(s);

    await s.press(send);

    const lines = s.lines();
    expect(lines[0]).toContain('⚠️ Срок');
    expect(lines[1]).toBe(ErrorText.of(TaskErrors.ALREADY_DONE.make()).summary);
    expect(lines[2]).toBe('Шаг 4/5: Срок');
    expect(lines[3]).toBe('Сейчас: 12.12.2026 09:30');
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'dueOn' });
    expect(s.calls.sent).toEqual([]);
  });

  test('refused без поля: итог с замечанием формы, введённое цело, «✅ Отправить» доступна', async () => {
    const s = sceneOf(make());
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(TaskErrors.ARCHIVED.make())),
    );
    await createToSummary(s);

    await s.press(send);

    const lines = s.lines();
    expect(lines[1]).toBe('Итог');
    expect(lines[2]).toBe(ErrorText.of(TaskErrors.ARCHIVED.make()).summary);
    expect(lines).toContain('Название: Помыть полы');
    expect(lines).toContain('Срок: 12.12.2026 09:30');
    expect(s.labels()).toContain(send);
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
    expect(s.calls.sent).toEqual([]);
  });
});

describe.each(MESSENGERS)(
  'Мастер — запрос уже принят: REQUEST_CONFLICT (%s)',
  (_name, make) => {
    /** Ответ сервера: запрос с этим ключом уже принят, повторять его нечего. */
    const conflict = (reason: 'input' | 'in_progress' | 'executed') =>
      CoreErrors.REQUEST_CONFLICT.make({ requestId: 'form-1', reason });
    /** Запрос исполнен: другой вход (`input`) или ответ не хранится (`executed`). */
    const SPENT = ['input', 'executed'] as const;

    test.each(SPENT)(
      '%s: отправка после сетевого сбоя: мастер отброшен, вид экрана с текстом отказа ядра; ввод повторно не уходит',
      async (reason) => {
        const s = sceneOf(make());
        s.kit.ucs.answer(
          CompleteTaskUcDef,
          err(ErrorDef.serialize(conflict(reason))),
        );
        await createToSummary(s);

        await s.press(send);

        expect(s.body()).toBe(
          `${reason === 'input' ? FORM_TEXTS.superseded : ErrorText.of(conflict(reason)).summary}\n\nЗапись`,
        );
        expect(s.draft()).toBeUndefined();
        expect(s.requestIds()).toEqual(['form-1']);
        expect(s.calls.sent).toEqual([]);
      },
    );

    test.each(SPENT)(
      '%s: после отказа новый ввод — новая форма с новым ключом повтора, а не повтор с тем же',
      async (reason) => {
        const s = sceneOf(make());
        s.kit.ucs.answer(
          CompleteTaskUcDef,
          err(ErrorDef.serialize(conflict(reason))),
        );
        await createToSummary(s);
        await s.press(send);
        s.kit.ucs.answer(CompleteTaskUcDef, recordAnswer(s.world));

        await s.open('Подать');
        await fillCreate(s);
        await s.press(send);

        expect(s.requestIds()).toEqual(['form-1', 'form-2']);
        expect(s.calls.sent).toHaveLength(1);
      },
    );

    test('in_progress: первый запрос ещё идёт — мастер жив, отказ без поля на итоге, введённое цело', async () => {
      const s = sceneOf(make());
      const running = CoreErrors.REQUEST_CONFLICT.make({
        requestId: 'form-1',
        reason: 'in_progress',
      });
      s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(running)));
      await createToSummary(s);

      await s.press(send);

      const lines = s.lines();
      expect(lines[1]).toBe('Итог');
      expect(lines[2]).toBe(
        `${FORM_TEXTS.stillRunning} ${CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel)}`,
      );
      expect(lines).toContain('Название: Помыть полы');
      expect(s.labels()).toContain(send);
      expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
      expect(s.calls.sent).toEqual([]);
    });
  },
);

describe('Мастер — свои тексты отказов экрана (D-UI-136)', () => {
  test('refused с кодом из catches и полем: замечание — текст представления экрана, не текст ядра; поле и ввод целы', async () => {
    const s = sceneOf(MemoryMessenger.editing(), wizardViews(RECORD_CAUGHT));
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );
    await createToSummary(s);

    await s.press(send);

    const lines = s.lines();
    expect(lines[0]).toContain('⚠️ Срок');
    expect(lines[1]).toBe(RECORD_CAUGHT[TaskErrors.ALREADY_DONE.code]);
    expect(lines[1]).not.toBe(
      ErrorText.of(TaskErrors.ALREADY_DONE.make()).summary,
    );
    expect(lines[2]).toBe('Шаг 4/5: Срок');
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'dueOn' });
    expect(s.calls.sent).toEqual([]);
  });

  test('refused без своего текста у экрана: текст ядра (прежнее поведение)', async () => {
    const s = sceneOf(MemoryMessenger.editing(), wizardViews({}));
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );
    await createToSummary(s);

    await s.press(send);

    expect(s.lines()[1]).toBe(
      ErrorText.of(TaskErrors.ALREADY_DONE.make()).summary,
    );
  });
});

describe('Мастер — правка после отказа с полем', () => {
  test('новое значение поля и повторная отправка: прежний ключ повтора, остальное введённое цело', async () => {
    const s = sceneOf();
    s.kit.ucs.answer(
      CompleteTaskUcDef,
      err(ErrorDef.serialize(TaskErrors.ALREADY_DONE.make())),
    );
    await createToSummary(s);
    const form = s.formId();
    await s.press(send);
    s.kit.ucs.answer(CompleteTaskUcDef, recordAnswer(s.world));

    await s.text('13.12.2026 10:00');
    await s.press(next);
    await s.press(send);

    expect(s.requestIds()).toEqual([form, form]);
    expect(s.calls.sent).toMatchObject([
      {
        action: 'file',
        input: { title: 'Помыть полы', dueOn: '2026-12-13T05:00:00.000Z' },
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });
});

describe.each(MESSENGERS)('Мастер — конфликт версий (%s)', (_name, make) => {
  /** Запись изменили в другом окне: версия и два поля, которые человек не трогал. */
  const changedElsewhere = (s: Scene) => {
    s.world.record = {
      ...s.world.record,
      version: EDIT_VERSION + 1,
      dueOn: '2026-12-20T04:30:00.000Z',
      comment: 'Из другого окна',
    };
  };

  test('заметка «Данные изменились…», затем шаг первого изменившегося поля со свежим значением', async () => {
    const s = sceneOf(make());
    await editToSummary(s);
    changedElsewhere(s);
    const from = s.messenger.journal.length;

    await s.press(send);

    const [note, step, ...rest] = s.reactions(from);
    expect(note).toBe(FORM_TEXTS.conflict);
    expect(rest).toEqual([]);
    const lines = (step ?? '').split('\n').filter((line) => line !== '');
    expect(lines[0]).toContain('🔵 Срок');
    expect(lines[1]).toBe('Шаг 4/6: Срок');
    expect(lines[2]).toBe('Сейчас: 20.12.2026 09:30');
    expect(s.draft()?.cursor).toEqual({ kind: 'field', name: 'dueOn' });
  });
});

describe('Мастер — конфликт версий: что остаётся и что оживает', () => {
  test('нетронутые поля свежие, введённое осталось: итог после конфликта', async () => {
    const s = sceneOf();
    await editToSummary(s);
    s.world.record = {
      ...s.world.record,
      version: EDIT_VERSION + 1,
      dueOn: '2026-12-20T04:30:00.000Z',
      comment: 'Из другого окна',
    };
    await s.press(send);

    for (let step = 0; step < 3; step += 1) await s.press(next);

    expect(s.lines().slice(1)).toEqual([
      'Итог',
      '✏️ Название: Новое название',
      'Приоритет: Обычный',
      'Дни: Пн',
      'Срок: 20.12.2026 09:30',
      'Комментарий: Из другого окна',
      'Код доступа: задано',
    ]);
  });

  test('следующий «✅ Отправить» уходит с новой версией и прежним ключом повтора', async () => {
    const s = sceneOf();
    await editToSummary(s);
    const form = s.formId();
    s.world.record = {
      ...s.world.record,
      version: EDIT_VERSION + 1,
      dueOn: '2026-12-20T04:30:00.000Z',
    };
    await s.press(send);
    expect(s.calls.sent).toEqual([]);

    for (let step = 0; step < 3; step += 1) await s.press(next);
    await s.press(send);

    expect(s.requestIds()).toEqual([form, form]);
    expect(
      s.kit.ucs.calls.map(
        (call) => (call.input as { expectedVersion?: number }).expectedVersion,
      ),
    ).toEqual([EDIT_VERSION, EDIT_VERSION + 1]);
    expect(s.calls.sent).toMatchObject([
      {
        action: 'save',
        expectedVersion: EDIT_VERSION + 1,
        input: { title: 'Новое название' },
      },
    ]);
    expect(s.draft()).toBeUndefined();
  });

  test('изменилась одна версия, значения те же: курсор остаётся на итоге', async () => {
    const s = sceneOf();
    await editToSummary(s);
    s.world.record = { ...s.world.record, version: EDIT_VERSION + 1 };

    await s.press(send);

    expect(s.lines()[1]).toBe('Итог');
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });
  });

  test('экран обновлён на месте: ревизия +1, номер экрана прежний, старая кнопка вида жива', async () => {
    const s = sceneOf();
    await s.enter('record');
    const toBoard = s.refOf('На доску');
    await s.open('Сохранить');
    await s.text('Новое название');
    for (let step = 0; step < 5; step += 1) await s.press(next);
    const revision = s.revision() ?? 0;
    const serial = s.conversation.snapshot().screen?.serial;
    s.world.record = { ...s.world.record, version: EDIT_VERSION + 1 };

    await s.press(send);

    expect(s.revision()).toBe(revision + 1);
    expect(s.conversation.snapshot().screen?.serial).toBe(serial);

    await s.pressRef(toBoard);

    expect(s.body()).toBe('Доска');
  });
});

const hint = CONVERSATION_TEXTS.checkByCancel(WIZARD_TEXTS.cancel);
const UNAVAILABLE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const conflictOf = (reason: 'input' | 'in_progress' | 'executed') =>
  CoreErrors.REQUEST_CONFLICT.make({ requestId: 'form-1', reason });

/** Отказы, после которых мастер жив, а дело могло исполниться: замечание на «Итоге». */
const UNKNOWN_OUTCOMES: readonly (readonly [string, DomainError, string])[] = [
  [
    'SERVICE_UNAVAILABLE',
    UNAVAILABLE,
    `${ErrorText.of(UNAVAILABLE).summary}. ${FORM_TEXTS.unsure} ${hint}`,
  ],
  [
    'SERVER_INTERNAL',
    CoreErrors.SERVER_INTERNAL.make(),
    `${ErrorText.of(CoreErrors.SERVER_INTERNAL.make()).summary}. ${FORM_TEXTS.unsure} ${hint}`,
  ],
  [
    'REQUEST_CONFLICT in_progress',
    conflictOf('in_progress'),
    `${FORM_TEXTS.stillRunning} ${hint}`,
  ],
];

describe('Мастер — неизвестный исход: человек это знает, экран перечитан', () => {
  /** «Запись», вид которой показывает название. */
  const titled = (
    onContext?: () => void,
    messenger = MemoryMessenger.editing(),
    snapshot?: ConversationSnapshot,
  ) =>
    sceneOf(
      messenger,
      wizardViews({}, ({ data }) => `Запись: ${data?.title}`),
      onContext,
      snapshot,
    );

  const refuse = (s: Scene, error: DomainError) =>
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(error)));

  /** «Подать» отправлена и получила отказ `error`; после отказа запись на сервере сменилась. */
  const sendRefused = async (s: Scene, error: DomainError = UNAVAILABLE) => {
    refuse(s, error);
    await createToSummary(s);
    await s.press(send);
    s.world.record.title = 'Свежее название';
  };

  /** «Отмена» и согласие под сомнением. */
  const closeInput = async (s: Scene) => {
    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.closeYes);
  };

  test.each(UNKNOWN_OUTCOMES)(
    '%s: на итоге — фраза целиком, чтения ещё нет; «Отмена» читает экран один раз и показывает свежее',
    async (_name, error, remark) => {
      const s = titled();
      await sendRefused(s, error);

      expect(s.lines()[2]).toBe(remark);
      expect(s.world.loads).toBe(1);

      await closeInput(s);

      expect(s.world.loads).toBe(2);
      expect(s.body()).toBe(
        `${CONVERSATION_TEXTS.inputUnsure}\n\nЗапись: Свежее название`,
      );
    },
  );

  test('вопрос отмены под сомнением — другие слова; «Продолжить ввод» возвращает на итог без чтения', async () => {
    const s = titled();
    await sendRefused(s);

    await s.press(WIZARD_TEXTS.cancel);

    expect(s.body()).toBe(
      'Закрыть ввод? Если уже записалось, это не отменится.',
    );
    expect(s.labels()).toEqual(['Закрыть ввод', WIZARD_TEXTS.resume]);

    await s.press(WIZARD_TEXTS.resume);

    expect(s.lines()[1]).toBe(WIZARD_TEXTS.summary);
    expect(s.world.loads).toBe(1);
  });

  test('слова — дословно: замечание на итоге и ответ на закрытие', async () => {
    const s = titled();
    await sendRefused(s);

    expect(s.lines()[2]).toBe(
      'Сервис недоступен. Записалось ли, неизвестно. Чтобы проверить, нажми «❌ Отмена» — покажу, как сейчас.',
    );

    await closeInput(s);

    expect(s.lines()[0]).toBe(CONVERSATION_TEXTS.inputUnsure);
  });

  test('отказ другого рода сомнения не снимает', async () => {
    const s = titled();
    await sendRefused(s);
    refuse(
      s,
      CoreErrors.ACCESS_DENIED.make({ rule: 'isOwner', denyMessage: 'Нет' }),
    );
    await s.press(send);

    await closeInput(s);

    expect(s.world.loads).toBe(2);
    expect(s.body()).toContain(CONVERSATION_TEXTS.inputUnsure);
  });

  test('«Назад» из итога — шаг мастера без чтения; «Отмена» после него читает', async () => {
    const s = titled();
    await sendRefused(s);

    await s.press(WIZARD_TEXTS.prev);
    expect(s.world.loads).toBe(1);

    await closeInput(s);

    expect(s.world.loads).toBe(2);
    expect(s.body()).toContain('Запись: Свежее название');
  });

  test('новая команда после отказа читает экран один раз', async () => {
    const s = titled();
    await sendRefused(s);

    await s.enter('record');

    expect(s.world.loads).toBe(2);
    expect(s.body()).toContain('Запись: Свежее название');
  });

  test.each([
    ['input', FORM_TEXTS.superseded],
    ['executed', ErrorText.of(conflictOf('executed')).summary],
  ] as const)(
    'REQUEST_CONFLICT %s: мастер снят — экран прочитан сразу',
    async (reason, said) => {
      const s = titled();
      s.kit.ucs.answer(CompleteTaskUcDef, () => {
        s.world.record.title = 'Свежее название';
        return err(ErrorDef.serialize(conflictOf(reason)));
      });
      await createToSummary(s);

      await s.press(send);

      expect(s.world.loads).toBe(2);
      expect(s.body()).toBe(`${said}\n\nЗапись: Свежее название`);
    },
  );

  /** Прежняя карточка под сомнением: слова о закрытом вводе, строка о нажатии, старые данные. */
  const kept = (lead: string) =>
    `${lead}\n\n${CONVERSATION_TEXTS.press}\n\nЗапись: Помыть полы`;

  test('перечитать не вышло — прежняя карточка и её кнопки под пометкой', async () => {
    const s = titled();
    await sendRefused(s);
    s.world.failure = UNAVAILABLE;

    await closeInput(s);

    expect(s.body()).toBe(kept(CONVERSATION_TEXTS.inputUnsure));
    expect(s.labels()).toContain('Сохранить');
  });

  test('успех после сомнения: ядро уже перечитало — второго чтения нет, карточка свежая', async () => {
    let succeeded = false;
    const s = titled(() => {
      // Следующее чтение отказало бы: до него дело дойти не должно.
      if (succeeded) s.world.failure = UNAVAILABLE;
    });
    await sendRefused(s);
    s.kit.ucs.answer(CompleteTaskUcDef, () => {
      succeeded = true;
      return ok({});
    });

    await s.press(send);

    expect(s.body()).toBe('Запись: Свежее название');
    expect(s.world.loads).toBe(2);
  });

  /** Чтение бросило: сигнал не падает, карточка прежняя, следующее нажатие показывает свежую. */
  const expectKept = async (s: Scene, lead: string) => {
    expect(s.body()).toBe(kept(lead));

    s.world.throws = undefined;
    await s.press('Сохранить');

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.checked}\n\nЗапись: Свежее название`,
    );
  };

  test.each(MESSENGERS)(
    'чтение бросило при закрытии ввода — прежняя карточка, нажатие проверяет (%s)',
    async (_name, make) => {
      const s = titled(undefined, make());
      await sendRefused(s);
      s.world.throws = new Error('load-mark-q7');

      await closeInput(s);

      await expectKept(s, CONVERSATION_TEXTS.inputUnsure);
    },
  );

  test.each(MESSENGERS)(
    'чтение бросило, когда отказ снял мастера, — причина сказана, карточка прежняя (%s)',
    async (_name, make) => {
      const s = titled(undefined, make());
      s.kit.ucs.answer(CompleteTaskUcDef, () => {
        s.world.throws = new Error('load-mark-q7');
        s.world.record.title = 'Свежее название';
        return err(ErrorDef.serialize(conflictOf('input')));
      });
      await createToSummary(s);

      await s.press(send);

      await expectKept(s, FORM_TEXTS.superseded);
    },
  );

  test('чтение бросило на перечитывании по сигналу при живом мастере — его шаг на месте', async () => {
    const s = titled();
    await sendRefused(s);
    s.world.throws = new Error('load-mark-q7');

    s.kit.refresh.emit(refreshSignal('e-doubt'));
    await s.conversation.settled();

    expect(s.labels()).toContain(send);
    expect(s.draft()).toBeDefined();
  });

  test('представление упало на свежих данных под сомнением при живом мастере — его шаг на месте', async () => {
    const s = sceneOf(
      MemoryMessenger.editing(),
      wizardViews({}, ({ data }) => {
        if (data?.title === 'сломан') throw new Error('render-mark');
        return `Запись: ${data?.title}`;
      }),
    );
    await sendRefused(s);
    s.world.record.title = 'сломан';

    s.kit.refresh.emit(refreshSignal('e-doubt'));
    await s.conversation.settled();

    expect(s.labels()).toContain(send);
    expect(s.draft()).toBeDefined();
  });

  test('экран под сомнением отказал определённо — отказ вместо карточки, ответ на закрытие сказан', async () => {
    const s = titled();
    await sendRefused(s);
    const denied = CoreErrors.ACCESS_DENIED.make({
      rule: 'isOwner',
      denyMessage: 'Нет',
    });
    s.world.failure = denied;

    await closeInput(s);

    expect(s.body()).toStartWith(`${CONVERSATION_TEXTS.inputUnsure}\n\n`);
    expect(s.body()).not.toContain('Запись');
    expect(s.labels()).toEqual([VIEW_TEXTS.retry, VIEW_TEXTS.home]);
    expect(s.draft()).toBeUndefined();
  });

  test.each([
    [
      'ACCESS_DENIED',
      CoreErrors.ACCESS_DENIED.make({ rule: 'isOwner', denyMessage: 'Нет' }),
    ],
    [
      'SERVICE_REFUSED',
      CoreErrors.SERVICE_REFUSED.make({ service: 'tasks', code: 'X' }),
    ],
    ['OUTPUT_VALIDATION', CoreErrors.OUTPUT_VALIDATION.make({ issues: [] })],
    ['отказ на поле', TaskErrors.ALREADY_DONE.make()],
  ])(
    '%s: фразы нет, слова отмены обычные, «Отмена» не читает',
    async (_name, error) => {
      const s = titled();
      await sendRefused(s, error);
      expect(s.body()).not.toContain(FORM_TEXTS.unsure);
      expect(s.body()).not.toContain(hint);

      await s.press(WIZARD_TEXTS.cancel);
      expect(s.body()).toBe(WIZARD_TEXTS.cancelConfirm);
      await s.press(WIZARD_TEXTS.cancelYes);

      expect(s.world.loads).toBe(1);
      expect(s.body()).toBe(
        `${CONVERSATION_TEXTS.cancelled}\n\nЗапись: Помыть полы`,
      );
    },
  );

  test('отмена без отправки не читает', async () => {
    const s = titled();
    await createToSummary(s);

    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.cancelYes);

    expect(s.world.loads).toBe(1);
  });

  test('отказ чтения при входе — без фразы', async () => {
    const s = titled();
    s.world.failure = UNAVAILABLE;

    await s.enter('record');

    expect(s.body()).toBe(ErrorText.of(UNAVAILABLE).summary);
  });

  test('после подъёма из снимка сомнения нет: слова обычные, экран читается самим подъёмом', async () => {
    const s = titled();
    await sendRefused(s);
    const restored = titled(undefined, s.messenger, s.conversation.snapshot());
    restored.world.record.title = 'Свежее название';

    await restored.press(WIZARD_TEXTS.cancel);
    expect(restored.body()).toBe(WIZARD_TEXTS.cancelConfirm);
    await restored.press(WIZARD_TEXTS.cancelYes);

    expect(restored.world.loads).toBe(1);
    expect(restored.body()).toBe(
      `${CONVERSATION_TEXTS.cancelled}\n\nЗапись: Свежее название`,
    );
  });
});
