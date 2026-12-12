import { describe, expect, test } from 'bun:test';
import { type DomainError, ok, type Result } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import {
  RuntimeKit,
  requestTrace,
  testRenderContext,
} from '../../testing/ui-runtime.fixture';
import { ScreenDef } from '../manifest/screen-def';
import { UiModuleDef } from '../manifest/ui-module-def';
import { UiSetDef } from '../manifest/ui-set-def';
import type { Availability } from '../screen/availability';
import { CodeDefect } from '../screen/code-defect';
import { ScreenCode } from '../screen/screen-code';
import type { ActionSteps, AvailabilityFns } from '../screen/screen-code.types';
import { AppCodeLoaders } from './app-code-loaders';
import { CodeLoader, CodeLoaders } from './code-loaders';
import type { ActionView } from './outcome.types';
import { ScreenUnit } from './screen-unit';

// Действие-ссылка (D-UI-168) в исполнителе: вид несёт адрес по пути из Def,
// «нет адреса», `hidden` и `disabled` — действия в виде нет; «только чтение»
// ссылку не гасит. Шаг кода ссылке не нужен, заданный шаг — дефект;
// исполнить ссылку нельзя — `unavailable: unknown`.

const URL_JOIN = 'https://example.org/join/zq-group';

const GroupScreenDef = ScreenDef.define({
  name: 'group',
  label: 'Группа',
  description: 'Карточка группы со ссылкой-приглашением.',
  reads: [],
  data: v.object({
    group: v.optional(
      v.object({
        inviteUrl: v.optional(
          v.nullable(v.pipe(v.string(), v.description('Адрес'))),
        ),
      }),
    ),
  }),
  actions: {
    join: {
      label: 'Войти в группу',
      description: 'Ссылка на приглашение группы.',
      hint: 'Откроется в браузере',
      link: 'group.inviteUrl',
    },
    stay: { label: 'Остаться', description: 'Остаётся на экране.' },
  },
});

type Group = typeof GroupScreenDef;
type GroupData = v.InferOutput<Group['data']>;

/** Код группы: ответ доступности ссылки задаёт тест. */
class GroupCode extends ScreenCode<Group> {
  override readonly actions: Partial<ActionSteps<Group>> = {
    stay: { done: () => GroupScreenDef.at({}) },
  };
  override readonly availability: Partial<AvailabilityFns<Group>>;

  constructor(
    private readonly data: GroupData = { group: { inviteUrl: URL_JOIN } },
    join: Availability = { kind: 'available' },
  ) {
    super();
    this.availability = { join: () => join };
  }

  override async load(): Promise<Result<GroupData, DomainError>> {
    return ok(this.data);
  }
}

/** Код, задавший шаг ссылке в обход типа. */
class StepOnLink extends GroupCode {
  override readonly actions = {
    stay: { done: () => GroupScreenDef.at({}) },
    join: { done: () => GroupScreenDef.at({}) },
  } as Partial<ActionSteps<Group>>;
}

/** Вид ссылки `join` по данным кадра; нет в виде — `undefined`. */
const joinOf = (
  data: unknown,
  code = new GroupCode(),
  context = testRenderContext,
): ActionView | undefined =>
  new ScreenUnit(GroupScreenDef, code)
    .present({ params: {}, data, state: undefined }, context)
    .actions.find((action) => action.name === 'join');

describe('ScreenUnit.present — действие-ссылка', () => {
  test('адрес по вложенному пути — ActionView.link, доступно, без полей', () => {
    expect(joinOf({ group: { inviteUrl: URL_JOIN } })).toStrictEqual({
      name: 'join',
      hint: 'Откроется в браузере',
      availability: { kind: 'available' },
      fields: [],
      link: URL_JOIN,
    });
  });

  test.each<[string, unknown]>([
    ['нет родителя', {}],
    ['нет поля', { group: {} }],
    ['undefined', { group: { inviteUrl: undefined } }],
    ['null', { group: { inviteUrl: null } }],
    ['пустая строка', { group: { inviteUrl: '' } }],
    ['не строка', { group: { inviteUrl: 42 } }],
  ])('%s — ссылки в виде нет', (_, data) => {
    expect(joinOf(data)).toBeUndefined();
  });

  test.each<[string, Availability]>([
    ['hidden', { kind: 'hidden' }],
    ['disabled', { kind: 'disabled', text: 'Группа закрыта' }],
  ])('ответ доступности %s — ссылки в виде нет', (_, answer) => {
    const code = new GroupCode(undefined, answer);

    expect(joinOf({ group: { inviteUrl: URL_JOIN } }, code)).toBeUndefined();
  });

  test('«только чтение» ссылку не гасит', () => {
    const join = joinOf({ group: { inviteUrl: URL_JOIN } }, new GroupCode(), {
      ...testRenderContext,
      readOnly: true,
    });

    expect(join).toMatchObject({
      availability: { kind: 'available' },
      link: URL_JOIN,
    });
  });

  test('у прочих действий ключа link нет', () => {
    const stay = new ScreenUnit(GroupScreenDef, new GroupCode())
      .present(
        { params: {}, data: { group: {} }, state: undefined },
        testRenderContext,
      )
      .actions.find((action) => action.name === 'stay');

    expect(stay).toBeDefined();
    expect(stay).not.toHaveProperty('link');
  });
});

describe('ScreenUnit — сверка кода со ссылкой', () => {
  test('у ссылки нет шага — без броска', () => {
    expect(() => new ScreenUnit(GroupScreenDef, new GroupCode())).not.toThrow();
  });

  test('шаг у ссылки — CodeDefect с именем действия', () => {
    const run = () => new ScreenUnit(GroupScreenDef, new StepOnLink());

    expect(run).toThrow(CodeDefect);
    expect(run).toThrow(
      'Экран group: код экрана задал шаг действию-ссылке join',
    );
  });
});

const GroupUiModuleDef = UiModuleDef.define({
  name: 'groups',
  label: 'Группы',
  description: 'Экран группы со ссылкой.',
  screens: [GroupScreenDef],
  stories: [],
});

const GroupSetDef = UiSetDef.define({
  name: 'groupUi',
  label: 'Набор групп',
  description: 'Экран со ссылкой для исполнителя.',
  app: ExampleAppDef,
  modules: [GroupUiModuleDef],
});

const kitOf = () =>
  new RuntimeKit(
    AppCodeLoaders.ofSet(GroupSetDef, [
      CodeLoaders.of(GroupUiModuleDef, [
        CodeLoader.screen(GroupScreenDef, async () => new GroupCode()),
      ]),
    ]),
  );

describe('ActionRun — действие-ссылка не исполняется', () => {
  test.each([
    ['обычный контекст', false],
    ['«только чтение»', true],
  ])('%s — unavailable: unknown, UC не вызван', async (_, readOnly) => {
    const kit = kitOf();
    const instance = await kit.runtime.open(
      GroupScreenDef.at({}),
      RuntimeKit.options({ readOnly }),
    );
    const before = kit.ucs.names();

    const outcome = await instance.act({
      action: 'join',
      input: undefined,
      revision: 1,
      trace: requestTrace('r-join'),
    });

    expect(outcome).toEqual({ kind: 'unavailable', reason: 'unknown' });
    expect(kit.ucs.names()).toEqual(before);
    expect(instance.view().revision).toBe(1);
  });
});
