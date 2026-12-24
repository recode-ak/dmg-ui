import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import { AskUcDef, EndTalkUcDef } from 'dmg-core/agent';
import { UiIds } from 'dmg-ui';
import { TaskListScreenDef } from 'dmg-ui/example';
import { RuntimeKit, requestTrace } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import {
  AgentExampleUi,
  agentKit,
  agentSetOf,
  answered,
  conflict,
  GetAnswerUcDef,
  type Reply,
} from '../testing/agent-ui.fixture';

// Экран разговора: что он показывает, что шлёт агенту и какие кнопки даёт.

const screen = AgentExampleUi.screen;
type Params = Parameters<typeof screen.at>[0];

const SCREEN_ID = new UiIds(agentSetOf(AgentExampleUi)).screen(screen);
const LIST_ID = new UiIds(agentSetOf(AgentExampleUi)).screen(TaskListScreenDef);
const UNTIL = 1_800_000_000_000;

/** Экран по параметрам поверх ответа `getAnswer`. */
const openAgent = async (params: Params, reply: Reply = answered()) => {
  const kit = agentKit();
  kit.ucs.answer(GetAnswerUcDef, reply);
  const agent = await kit.runtime.open(screen.at(params), RuntimeKit.options());
  return { kit, agent };
};
type Opened = Awaited<ReturnType<typeof openAgent>>;

describe('экран agent: что показывает при открытии', () => {
  test('fresh — приглашение, хотя ответ есть', async () => {
    const { agent, kit } = await openAgent(
      { fresh: true },
      answered('Три задачи'),
    );

    expect(agent.view().data).toEqual({ say: 'invitation' });
    expect(kit.ucs.names()).toEqual(['getAnswer']);
  });

  test('пустые параметры и ответ есть — ответ с местом', async () => {
    const { agent } = await openAgent({}, answered('Три задачи', 'tasks'));

    expect(agent.view().data).toEqual({
      say: 'answer',
      answer: { text: 'Три задачи', place: 'tasks' },
    });
  });

  test('пустые параметры и ответа нет — приглашение', async () => {
    const { agent } = await openAgent({});

    expect(agent.view().data).toEqual({ say: 'invitation' });
  });

  test.each(['dayLimit', 'failed', 'changed'] as const)(
    'исход %s из параметров — он, а не ответ',
    async (outcome) => {
      const { agent } = await openAgent(
        { outcome, fresh: true },
        answered('Три задачи'),
      );

      expect(agent.view().data).toEqual({ say: outcome });
    },
  );

  test.each(['monthLimit', 'paused'] as const)(
    'исход %s со сроком — он, срок доходит до данных',
    async (outcome) => {
      const { agent } = await openAgent(
        { outcome, until: UNTIL, fresh: true },
        answered('Три задачи'),
      );

      expect(agent.view().data).toEqual({ say: outcome, until: UNTIL });
    },
  );

  test('перерыв уже шёл — это доходит до данных', async () => {
    const { agent } = await openAgent({
      outcome: 'paused',
      until: UNTIL,
      again: true,
    });

    expect(agent.view().data).toEqual({
      say: 'paused',
      until: UNTIL,
      again: true,
    });
  });

  test.each(['monthLimit', 'paused'] as const)(
    'исход %s без срока в адресе — неудача',
    async (outcome) => {
      const { agent } = await openAgent({ outcome }, answered('Три задачи'));

      expect(agent.view().data).toEqual({ say: 'failed' });
    },
  );
});

/** Отправка вопроса с открытого экрана. */
const ask = (agent: Opened['agent'], text = 'сколько задач') =>
  agent.act({
    action: 'ask',
    input: { text },
    revision: 1,
    trace: requestTrace('r-ask'),
  });

const moved = (params: Params) => ({
  kind: 'moved' as const,
  address: { screen: SCREEN_ID, params },
});

const inputOf = (kit: RuntimeKit, uc = 'ask') =>
  kit.ucs.calls.find((call) => call.uc === uc)?.input;

describe('экран agent: вопрос', () => {
  test.each([
    ['с fresh', { fresh: true }, true],
    ['без fresh', {}, false],
  ] as const)(
    '%s — во вход UC идут текст и fresh',
    async (_, params, fresh) => {
      const { kit, agent } = await openAgent(params, answered('Три задачи'));
      kit.ucs.answer(AskUcDef, ok({ outcome: 'answered' }));

      await ask(agent);

      expect(v.parse(AskUcDef.input, inputOf(kit))).toStrictEqual({
        text: 'сколько задач',
        fresh,
      });
      expect(inputOf(kit)).toStrictEqual({ text: 'сколько задач', fresh });
    },
  );

  test('answered — пустые параметры, виден новый ответ', async () => {
    const { kit, agent } = await openAgent({ fresh: true });
    kit.ucs.answer(AskUcDef, ok({ outcome: 'answered' }));
    kit.ucs.answer(GetAnswerUcDef, answered('Пять задач'));

    expect(await ask(agent)).toEqual(moved({}));
  });

  test.each([
    { outcome: 'monthLimit', until: UNTIL },
    { outcome: 'paused', until: UNTIL },
    { outcome: 'paused', until: UNTIL, again: true },
    { outcome: 'dayLimit' },
    { outcome: 'failed' },
  ] as const)('$outcome — параметры те же', async (output) => {
    const { kit, agent } = await openAgent({ fresh: true });
    kit.ucs.answer(AskUcDef, ok(output));

    expect(await ask(agent)).toEqual(moved(output));
  });

  test('после дневного предела следующий вопрос — без fresh', async () => {
    const { kit, agent } = await openAgent({ fresh: true });
    kit.ucs.answer(AskUcDef, ok({ outcome: 'dayLimit' }));
    await ask(agent);

    const again = await kit.runtime.open(
      screen.at({ outcome: 'dayLimit' }),
      RuntimeKit.options(),
    );
    await ask(again, 'а теперь');

    expect(
      kit.ucs.calls.filter((call) => call.uc === 'ask').at(-1)?.input,
    ).toStrictEqual({ text: 'а теперь', fresh: false });
  });

  test.each([
    ['с fresh', { fresh: true }, { outcome: 'changed', fresh: true }],
    ['без fresh', {}, { outcome: 'changed' }],
  ] as const)(
    'конфликт версии %s — changed, fresh сохранён',
    async (_, from, to) => {
      const { kit, agent } = await openAgent(from, answered('Три задачи'));
      kit.ucs.answer(AskUcDef, conflict());

      expect(await ask(agent)).toEqual(moved(to));
    },
  );
});

describe('экран agent: выход', () => {
  test('заканчивает разговор и выходит из сторис', async () => {
    const { kit, agent } = await openAgent({}, answered('Три задачи'));
    kit.ucs.answer(EndTalkUcDef, ok({}));

    const result = await agent.act({
      action: 'finish',
      revision: 1,
      trace: requestTrace('r-finish'),
    });

    expect(result).toMatchObject({ kind: 'exited', exit: 'finished' });
    expect(v.parse(EndTalkUcDef.input, inputOf(kit, 'endTalk'))).toEqual({});
  });
});

/** Ответ о действии из вида: скрытого в виде нет. */
const shown = (agent: Opened['agent']) =>
  agent
    .view()
    .actions.filter((action) => action.availability.kind === 'available')
    .map((action) => action.name);

describe('экран agent: место из ответа', () => {
  test.each([
    ['tasks', 'toTasks'],
    ['people', 'toPeople'],
  ])('место %s — видна только кнопка %s', async (place, action) => {
    const { agent } = await openAgent({}, answered('Ответ', place));

    expect(shown(agent)).toEqual(['ask', action, 'finish']);
  });

  test.each([
    ['ключа нет среди мест', {}, answered('Ответ', 'other')],
    ['ответ без места', {}, answered('Ответ')],
    ['приглашение', { fresh: true }, answered('Ответ', 'tasks')],
    ['неудача', { outcome: 'failed' }, answered('Ответ', 'tasks')],
  ] as const)('%s — кнопок мест нет', async (_, params, reply) => {
    const { agent } = await openAgent(params, reply);

    expect(shown(agent)).toEqual(['ask', 'finish']);
  });

  test('нажатие ведёт по адресу места', async () => {
    const { agent } = await openAgent({}, answered('Ответ', 'tasks'));

    const result = await agent.act({
      action: 'toTasks',
      revision: 1,
      trace: requestTrace('r-place'),
    });

    expect(result).toEqual({
      kind: 'moved',
      address: { screen: LIST_ID, params: { page: 0 } },
    });
  });
});

describe('экран agent: чтение ответа отказано', () => {
  test.each([
    ['с fresh', { fresh: true }],
    ['с исходом', { outcome: 'failed' }],
    ['без параметров', {}],
  ] as const)('%s — отказ, а не приглашение', async (_, params) => {
    const { agent } = await openAgent(
      params,
      err(
        ErrorDef.serialize(
          CoreErrors.ACCESS_DENIED.make({ rule: 'r', denyMessage: 'нельзя' }),
        ),
      ),
    );

    expect(agent.view()).toMatchObject({
      status: 'refused',
      refusal: { code: CoreErrors.ACCESS_DENIED.code },
    });
  });
});
