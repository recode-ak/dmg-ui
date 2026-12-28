import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { CompleteTaskUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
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

// Отказ на форме (D-UI-235) в беседе: код `catches` с `form` оставляет мастера
// на итоге с текстом представления и введённым, повтор идёт с тем же ключом.
// Отказ `REQUEST_CONFLICT` живого мастера покрыт в
// `conversation-wizard-outcomes.test.ts`.

const UNAVAILABLE = CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' });
const OWN_TEXT = 'Задачи временно недоступны.';
const TASK = testUuid(7);
const { send, prev } = WIZARD_TEXTS;

const DeclineScreenDef = ScreenDef.define({
  name: 'decline',
  label: 'Отказ',
  description: 'Экран с формой из одного поля.',
  reads: [],
  data: v.object({}),
  actions: {
    decline: {
      label: 'Отказать',
      description: 'Отказ с причиной.',
      input: v.object({
        reason: v.pipe(v.string(), v.title('Причина')),
      }),
      uc: CompleteTaskUcDef,
    },
  },
  exits: { closed: { label: 'Закрыто', description: 'Работа окончена.' } },
  catches: [{ error: CoreErrors.SERVICE_UNAVAILABLE, form: true }],
});

type Screen = typeof DeclineScreenDef;

const module = UiModuleDef.define({
  name: 'refusal',
  label: 'Отказ на форме',
  description: 'Экран с отказом на форме.',
  screens: [DeclineScreenDef],
  stories: [],
});

const set = UiSetDef.define({
  name: 'refusalUi',
  label: 'Набор отказа',
  description: 'Экран с отказом на форме.',
  app: ExampleAppDef,
  modules: [module],
});

const app = UiAppDef.define({
  name: 'refusalDialog',
  label: 'Отказ',
  description: 'Приложение диалога с формой отказа.',
  set,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Отказ',
      description: 'Форма отказа.',
      address: DeclineScreenDef.at({}),
    },
  },
});

class DeclineCode extends ScreenCode<Screen> {
  /** Входы формы, дошедшие до `command`. */
  readonly sent: unknown[] = [];

  override readonly actions: Partial<ActionSteps<Screen>> = {
    decline: {
      command: ({ input }) => {
        this.sent.push(input);
        return { taskId: TASK };
      },
      done: () => DeclineScreenDef.exits.closed.with(),
      caught: () => DeclineScreenDef.exits.closed.with(),
    },
  };

  override async load() {
    return ok({});
  }
}

const views = AppChatViews.ofSet(set, [
  ChatViews.of(module, [
    ScreenPresenter.for(DeclineScreenDef, () => 'Отказ от задачи', {
      [CoreErrors.SERVICE_UNAVAILABLE.code]: OWN_TEXT,
    }),
  ]),
]);

/** Беседа с заполненной формой, первая отправка которой получила отказ. */
const refused = async () => {
  const code = new DeclineCode();
  const codes = AppCodeLoaders.ofSet(set, [
    CodeLoaders.of(module, [
      CodeLoader.screen(DeclineScreenDef, async () => code),
    ]),
  ]);
  const kit = new RuntimeKit(codes);
  kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(UNAVAILABLE)));
  const messenger = MemoryMessenger.editing();
  let ids = 0;
  let forms = 0;
  const conversation = new Conversation({
    app,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => `r-${ids}`),
    views,
    messenger,
    logger: new MemoryLogger(),
    peer: 'peer-a',
    person: testUuid(1),
    home: 'start',
    requestIds: () => {
      forms += 1;
      return `form-${forms}`;
    },
    epochs: () => 'ep001',
  });
  const head = () => {
    ids += 1;
    return { id: `s-${ids}`, peer: 'peer-a', sender: 'sender-a' };
  };
  /** Последнее показанное сообщение с кнопками. */
  const latest = () => {
    const entry = messenger.journal
      .filter(
        (item): item is Extract<MessengerEntry, { op: 'sent' | 'edited' }> =>
          item.op === 'sent' || item.op === 'edited',
      )
      .findLast((item) => item.message.options.length > 0);
    if (entry === undefined) throw new Error('сообщений с кнопками нет');
    return entry.message;
  };
  const labels = () => latest().options.map((o) => o.label);
  const press = (label: string) => {
    const option = latest().options.find((o) => o.label === label);
    if (option === undefined) {
      throw new Error(`нет кнопки «${label}»: ${labels().join(' | ')}`);
    }
    return conversation.receive({
      ...head(),
      kind: 'press',
      ref: option.ref,
      press: `p-${ids}`,
    });
  };
  const text = (value: string) =>
    conversation.receive({ ...head(), kind: 'text', text: value });

  await conversation.receive({ ...head(), kind: 'enter', entry: 'start' });
  await press('Отказать');
  await text('Уезжаю');

  return {
    code,
    kit,
    press,
    text,
    labels,
    lines: () =>
      PlainText.of(latest().text)
        .split('\n')
        .filter((line) => line !== ''),
    draft: () => conversation.snapshot().draft,
    requestIds: () =>
      kit.ucs.calls.map((call) =>
        'requestId' in call ? call.requestId : undefined,
      ),
  };
};

describe('Мастер из одного поля — отказ на форме', () => {
  test('итог с текстом представления экрана и введённым; «Отправить» повторяет тот же вызов, успех закрывает мастер', async () => {
    const s = await refused();

    const lines = s.lines();
    expect(lines).toContain('Итог');
    expect(lines).toContain(OWN_TEXT);
    expect(lines).toContain('Причина: Уезжаю');
    expect(s.labels()).toContain(send);
    expect(s.draft()?.cursor).toEqual({ kind: 'summary' });

    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press(send);

    expect(s.code.sent).toEqual([{ reason: 'Уезжаю' }, { reason: 'Уезжаю' }]);
    expect(s.requestIds()).toEqual(['form-1', 'form-1']);
    expect(s.draft()).toBeUndefined();
  });

  test('«Пред.» и другой текст после отказа — прежний ключ повтора', async () => {
    const s = await refused();
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));

    await s.press(prev);
    await s.text('Заболел');

    expect(s.code.sent).toEqual([{ reason: 'Уезжаю' }, { reason: 'Заболел' }]);
    expect(s.requestIds()).toEqual(['form-1', 'form-1']);
  });
});
