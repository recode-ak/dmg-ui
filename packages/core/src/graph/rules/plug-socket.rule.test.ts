import { describe, expect, test } from 'bun:test';
import * as v from 'valibot';
import { ArchReport, UiScene, UiSetScene } from '../../../testing/ui-arch';
import type { AnyNotificationDef } from '../../manifest/notification-def';
import type { PlugSpec } from '../../manifest/plug-def';
import { PlugShow } from '../../manifest/plug-show';
import type { AnyScreenDef } from '../../manifest/screen-def';
import type {
  AnySocketDef,
  SocketSpec,
  SocketTextSpec,
} from '../../manifest/socket-def';

// UI-45: у вклада место из набора, стоящее хотя бы на одном экране или
// уведомлении набора; иначе вклад «в никуда»: набор его не бросает, хозяина,
// который его покажет, нет. Ниже — перебор сочетаний договора места:
// допустимые сочетания дают граф без нарушений UI-44…UI-47. Недопустимые бросают до графа: сверку с
// договором — конструктор вклада (`plug-def.test.ts`, «сверка шаблонов с
// договором места»), ключ места — набор (`ui-set-def.test.ts`).

const PLUG = 'miniUi/todo/probe';

/** Экран `host`, ставящий место `socket` по пути `parts` к списку показов. */
const host = (socket: AnySocketDef): AnyScreenDef =>
  UiScene.screen('host', {
    data: v.object({ parts: v.array(PlugShow.schema(socket)) }),
    sockets: [{ socket, at: 'parts' }],
  });

describe('UI-45: место вклада в наборе и на экране', () => {
  test('место модуля набора на экране — нарушений нет', () => {
    const socket = UiScene.socket();
    const lines = new UiScene({
      screens: [host(socket)],
      sockets: [socket],
      plugs: [UiScene.plug(socket)],
    })
      .report()
      .rule('UI-45');

    expect(lines).toEqual([]);
  });

  test('место набора ни на одном экране — вклад «в никуда»', () => {
    const socket = UiScene.socket();
    const lines = new UiScene({
      screens: [UiScene.screen('plain')],
      sockets: [socket],
      plugs: [UiScene.plug(socket)],
    })
      .report()
      .rule('UI-45');

    expect(lines).toEqual([
      `UI-45: вклад ${PLUG}: место miniUi/todo/part не стоит ни на одном экране или уведомлении набора`,
    ]);
  });

  test('место только на уведомлении набора — нарушений нет', () => {
    const socket = UiScene.socket();
    const lines = new UiScene({
      screens: [UiScene.screen('plain')],
      notifications: [
        UiScene.notification('caseOpened', {
          data: v.object({ part: v.optional(PlugShow.schema(socket)) }),
          sockets: [{ socket, at: 'part' }],
        }),
      ],
      sockets: [socket],
      plugs: [UiScene.plug(socket)],
    })
      .report()
      .rule('UI-45');

    expect(lines).toEqual([]);
  });

  test('место вне набора — нарушение, даже если экран набора его ставит', () => {
    const socket = UiScene.socket();
    const lines = new UiScene({
      screens: [host(socket)],
      plugs: [UiScene.plug(socket)],
    })
      .report()
      .rule('UI-45');

    expect(lines).toEqual([
      `UI-45: вклад ${PLUG}: место «part» вне набора UI — его не объявил ни один модуль`,
    ]);
  });

  test('место и экран в модуле сервиса, вклад — в модуле потребителя: нарушений нет', () => {
    const socket = UiScene.socket();
    const scene = new UiSetScene({
      modules: {
        service: { screens: [host(socket)], sockets: [socket] },
        consumer: { screens: [], plugs: [UiScene.plug(socket)] },
      },
    });

    expect(
      ArchReport.of(UiScene.appOf(scene.set, [scene.app])).rule('UI-45'),
    ).toEqual([]);
  });
});

/** Строки правил места и вклада (UI-44…UI-47) сцены. */
const plugLines = (parts: {
  readonly socket: AnySocketDef;
  readonly plug: Partial<PlugSpec>;
  readonly screen?: AnyScreenDef;
  readonly notification?: AnyNotificationDef;
}): string[] => {
  const report = new UiScene({
    screens:
      parts.screen === undefined ? [UiScene.screen('plain')] : [parts.screen],
    notifications: parts.notification === undefined ? [] : [parts.notification],
    sockets: [parts.socket],
    plugs: [UiScene.plug(parts.socket, parts.plug)],
  }).report();
  return ['UI-44', 'UI-45', 'UI-46', 'UI-47'].flatMap((id) => report.rule(id));
};

/** Место с одним текстом `t` по договору `spec` и вариантами `variants`. */
const contract = (
  text: Partial<SocketTextSpec> | undefined,
  variants: SocketSpec['variants'] = 'any',
  take?: SocketSpec['take'],
): AnySocketDef =>
  UiScene.socket({
    texts:
      text === undefined
        ? {}
        : { t: { label: 'Текст', description: 'Текст.', ...text } },
    variants,
    ...(take === undefined ? {} : { take }),
  });

describe('перебор сочетаний договора: тексты required × many — допустимые', () => {
  const cases: readonly {
    readonly name: string;
    readonly text: Partial<SocketTextSpec>;
    readonly given: PlugSpec['texts'];
  }[] = [
    { name: 'необязательный, строка — дана', text: {}, given: { t: 'а' } },
    { name: 'необязательный, строка — не дана', text: {}, given: {} },
    {
      name: 'обязательный, строка — дана',
      text: { required: true },
      given: { t: 'а' },
    },
    {
      name: 'список — дан список',
      text: { many: true },
      given: { t: ['а', 'б'] },
    },
    { name: 'список — не дан', text: { many: true }, given: {} },
    {
      name: 'обязательный список — пустой список дан',
      text: { required: true, many: true },
      given: { t: [] },
    },
  ];

  for (const { name, text, given } of cases) {
    test(`${name} — граф без нарушений`, () => {
      const socket = contract(text);

      expect(
        plugLines({ socket, plug: { texts: given }, screen: host(socket) }),
      ).toEqual([]);
    });
  }
});

describe('перебор сочетаний договора: варианты any × именованные × required × вид — допустимые', () => {
  const press = UiScene.press('выполнит задачи');
  const cases: readonly {
    readonly name: string;
    readonly variants: SocketSpec['variants'];
    readonly given: PlugSpec['variants'];
  }[] = [
    { name: 'any — без вариантов', variants: 'any', given: {} },
    { name: 'any — любое имя', variants: 'any', given: { any: press } },
    {
      name: 'именованный необязательный — дан',
      variants: { ok: { kind: 'press' } },
      given: { ok: press },
    },
    {
      name: 'именованный необязательный — не дан',
      variants: { ok: { kind: 'press' } },
      given: {},
    },
    {
      name: 'именованный обязательный — дан',
      variants: { ok: { kind: 'press', required: true } },
      given: { ok: press },
    },
    {
      name: 'именованный переход необязательный — не дан',
      variants: { back: { kind: 'go' } },
      given: {},
    },
  ];

  for (const { name, variants, given } of cases) {
    test(`${name} — граф без нарушений`, () => {
      const socket = contract(undefined, variants);

      expect(
        plugLines({ socket, plug: { variants: given }, screen: host(socket) }),
      ).toEqual([]);
    });
  }
});

/** Уведомление `notice`, ставящее место `socket` по пути `part` к одному показу. */
const notice = (socket: AnySocketDef): AnyNotificationDef =>
  UiScene.notification('notice', {
    data: v.object({ part: v.optional(PlugShow.schema(socket)) }),
    sockets: [{ socket, at: 'part' }],
  });

describe('перебор сочетаний договора: take × место на экране, на уведомлении, без места', () => {
  for (const take of [undefined, v.object({ count: v.number() })]) {
    const label = take === undefined ? 'без take' : 'с take';

    test(`${label}, место на экране — граф без нарушений`, () => {
      const socket = contract(undefined, 'any', take);

      expect(plugLines({ socket, plug: {}, screen: host(socket) })).toEqual([]);
    });

    test(`${label}, место на уведомлении — граф без нарушений`, () => {
      const socket = contract(undefined, 'any', take);

      expect(
        plugLines({ socket, plug: {}, notification: notice(socket) }),
      ).toEqual([]);
    });

    test(`${label}, место ни на экране, ни на уведомлении — UI-45`, () => {
      expect(
        plugLines({ socket: contract(undefined, 'any', take), plug: {} }),
      ).toEqual([
        `UI-45: вклад ${PLUG}: место miniUi/todo/part не стоит ни на одном экране или уведомлении набора`,
      ]);
    });
  }
});

// Сочетания `at` — объект, массив, не туда — в `socket-at.rule.test.ts` (UI-47).
