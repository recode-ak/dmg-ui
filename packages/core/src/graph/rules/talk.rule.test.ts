import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { DomainIds } from 'dmg-core/graph';
import { CompleteTasksUcDef, ExampleAppDef } from 'dmg-core/testing/example';
import * as v from 'valibot';
import { UiScene } from '../../../testing/ui-arch';
import type { ActionSpec, ScreenSpec } from '../../manifest/screen-def';

// UI-53: экран-разговор (`talk`) — конец разговора есть действие экрана без
// строки, ввода и ссылки, а ввод самого разговора не подтверждают: тексты —
// в rules.md.

const RULE = 'UI-53';
const SCREEN = 'miniUi/todo/a';
const END = `${SCREEN}/stop`;
const DOMAIN_UNAVAILABLE = new DomainIds(ExampleAppDef).error(
  CoreErrors.SERVICE_UNAVAILABLE,
);

const described = <S extends v.GenericSchema>(schema: S) =>
  v.pipe(schema, v.description('Поле'));

const confirm = { label: 'Точно?', description: 'Проверка.' };

const action = (extra: Partial<ActionSpec> = {}): ActionSpec => ({
  label: 'Закончить',
  description: 'Заканчивает разговор.',
  ...extra,
});

const asking = action({
  input: v.object({ question: described(v.string()) }),
});

const data = v.object({
  tasks: v.array(
    v.object({ uuid: described(v.string()), title: described(v.string()) }),
  ),
  address: described(v.string()),
});

const row = { list: 'tasks', key: 'uuid', label: 'title' };

/** Строки UI-53 экрана `a` с разговором: конец — `stop`. */
const lines = (
  actions: Record<string, ActionSpec>,
  over: Partial<ScreenSpec> = {},
) =>
  new UiScene({
    screens: [
      UiScene.screen('a', {
        data,
        talk: { end: 'stop' },
        primary: 'ask',
        actions,
        ...over,
      }),
    ],
  })
    .report()
    .rule(RULE);

describe('UI-53: экран-разговор', () => {
  test('без нарушений: основное с вводом и действие-конец', () => {
    expect(lines({ ask: asking, stop: action() })).toEqual([]);
  });

  test('без нарушений: конец со своим confirm', () => {
    expect(lines({ ask: asking, stop: action({ confirm }) })).toEqual([]);
  });

  test('без нарушений: экран без talk — вход с confirm разрешён', () => {
    expect(
      lines(
        { ask: { ...asking, confirm }, stop: action() },
        { talk: undefined },
      ),
    ).toEqual([]);
  });

  test('нарушение: end называет не действие экрана', () => {
    expect(lines({ ask: asking })).toEqual([
      `${RULE}: экран ${SCREEN}: talk.end называет stop, такого действия нет`,
    ]);
  });

  test('нарушение: конец — действие строки; о вводе молчит', () => {
    const end = action({
      input: v.object({ taskId: described(v.string()) }),
      row,
    });

    expect(lines({ ask: asking, stop: end })).toEqual([
      `${RULE}: действие ${END}: конец разговора не может быть действием строки`,
    ]);
  });

  test('нарушение: конец с вводом', () => {
    expect(lines({ ask: asking, stop: asking })).toEqual([
      `${RULE}: действие ${END}: конец разговора не может быть с вводом`,
    ]);
  });

  test('нарушение: конец — ссылка', () => {
    expect(lines({ ask: asking, stop: action({ link: 'address' }) })).toEqual([
      `${RULE}: действие ${END}: конец разговора не может быть ссылкой`,
    ]);
  });

  test('нарушение: действие с вводом и confirm', () => {
    expect(lines({ ask: { ...asking, confirm }, stop: action() })).toEqual([
      `${RULE}: действие ${SCREEN}/ask: вход разговора не подтверждают: до ответа он лежит в снимке`,
    ]);
  });

  test('без нарушений: действие строки с вводом и confirm', () => {
    const pick = action({
      uc: CompleteTasksUcDef,
      input: v.object({ taskId: described(v.string()) }),
      row,
      confirm,
    });

    expect(lines({ ask: asking, pick, stop: action() })).toEqual([]);
  });

  test('нарушение: вариант вклада с вводом и confirm — тоже вход разговора', () => {
    const socket = UiScene.socket();
    const reply = UiScene.press('выполнит', {
      input: v.object({ taskId: described(v.string()) }),
      confirm,
    });

    expect(
      new UiScene({
        screens: [
          UiScene.screen('a', {
            data: v.object({ part: v.object({}) }),
            talk: { end: 'stop' },
            actions: { stop: action() },
            sockets: [{ socket, at: 'part' }],
          }),
        ],
        sockets: [socket],
        plugs: [UiScene.plug(socket, { variants: { reply } })],
      })
        .report()
        .rule(RULE),
    ).toEqual([
      `${RULE}: действие miniUi/todo/probe/reply: вход разговора не подтверждают: до ответа он лежит в снимке`,
    ]);
  });

  test('нарушение: код catches с form — отказ на форме', () => {
    expect(
      lines(
        { ask: asking, stop: action() },
        {
          catches: [{ error: CoreErrors.SERVICE_UNAVAILABLE, form: true }],
        },
      ),
    ).toEqual([
      `${RULE}: экран ${SCREEN}: отказ ${DOMAIN_UNAVAILABLE} на форме разговору не положен: введённое разговора канал не хранит`,
    ]);
  });

  test('без нарушений: код catches без form', () => {
    expect(
      lines(
        { ask: asking, stop: action() },
        { catches: [CoreErrors.SERVICE_UNAVAILABLE] },
      ),
    ).toEqual([]);
  });
});
