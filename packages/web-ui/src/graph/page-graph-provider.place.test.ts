import { describe, expect, test } from 'bun:test';
import { GetTaskUcDef } from 'dmg-core/testing/example';
import { UiAppDef } from 'dmg-ui';
import { ArchReport, UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { PageGraphProvider } from './page-graph-provider';

// PG-08 (D-UI-143): в приложении страничного канала уведомлений в место
// (`recipients.from: 'place'`) нет — страница не пишет в тему группы, а
// `UiNotifier` приложения без порта мест бросил бы при сборке; граф ловит
// это раньше. Правило смотрит уведомления приложений самого поставщика (ребро
// `includes`); уведомления людей и приложения других каналов не трогает.
// Тексты — без данных манифеста (ERR-07).

const PLACE = UiScene.notification('placeNote', {
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
  data: v.object({ title: v.string() }),
});
const PERSON = UiScene.notification('personNote');

const HEAD = 'PG-08: приложение miniConsole: уведомление miniUi/todo/placeNote';

/** Приложение `miniConsole` — страничное: поставщик получает его без маршрутов. */
const report = (notifications = [PLACE], appNotifications = notifications) => {
  const scene = new UiScene({ screens: [], notifications, appNotifications });
  const built = ArchReport.of(
    scene.arch([
      new PageGraphProvider({ apps: [{ app: scene.app, routes: [] }] }),
    ]),
  );
  // Граф собран: иначе правила не проверялись бы и «молчит» ничего не значит.
  expect(built.rule('ARC-13')).toEqual([]);
  return built;
};

describe('PG-08: в приложении страничного канала нет уведомлений в место', () => {
  test('уведомление в место в странице — строка PG-08 с приложением и уведомлением', () => {
    const lines = report().rule('PG-08');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(HEAD);
  });

  test('уведомление человека — PG-08 молчит', () => {
    expect(report([PERSON]).rule('PG-08')).toEqual([]);
  });

  test('уведомлений нет вовсе — PG-08 молчит', () => {
    expect(report([]).rule('PG-08')).toEqual([]);
  });

  test('уведомление в место есть в наборе, но в приложение не входит — PG-08 молчит', () => {
    expect(report([PLACE], []).rule('PG-08')).toEqual([]);
  });

  test('в приложении и место, и человек — строка только о месте', () => {
    const lines = report([PLACE, PERSON]).rule('PG-08');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(HEAD);
  });

  test('строка не содержит данных манифеста: подписи, описания, UC и поле входа (ERR-07)', () => {
    const [line] = report().rule('PG-08');

    expect(line).toBeDefined();
    for (const text of [PLACE.label, PLACE.description, 'getTask', 'taskId']) {
      expect(line?.slice(HEAD.length)).not.toContain(text);
    }
  });
});

describe('PG-08: границы поставщика', () => {
  test('приложение другого канала с уведомлением в место — PG-08 молчит: оно не страничное', () => {
    const scene = new UiScene({ screens: [], notifications: [PLACE] });
    const other = UiAppDef.define({
      name: 'otherChannel',
      label: 'Приложение другого канала',
      description: 'Приложение той же сцены в другом канале.',
      set: scene.set,
      channel: 'other-channel',
      stories: [],
      notifications: [PLACE],
      entries: {},
    });
    const built = ArchReport.of(
      UiScene.appOf(
        scene.set,
        [scene.app, other],
        [new PageGraphProvider({ apps: [{ app: scene.app, routes: [] }] })],
      ),
    );

    expect(built.rule('ARC-13')).toEqual([]);
    const lines = built.rule('PG-08');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(HEAD);
    expect(lines.join('\n')).not.toContain('otherChannel');
  });
});
