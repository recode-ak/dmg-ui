import { describe, expect, test } from 'bun:test';
import { GetTaskUcDef } from 'dmg-core/testing/example';
import { UiAppDef } from 'dmg-ui';
import { ArchReport, UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { MemoryMessenger } from '../../../testing';
import type { MessengerCapabilities } from '../../messenger/messenger.types';
import { ChatGraphProvider } from '../chat-graph-provider';

// CH-04 (D-UI-143): уведомление в место (`recipients.from: 'place'`) — только
// в приложении мессенджера с `capabilities.community.topic`: иначе
// `CommunityNotices` писать в тему нечем. Правило смотрит уведомления самого
// приложения (ребро `includes`) против возможностей его мессенджера (узел
// `chatMessenger` под ним); уведомления людей не трогает. Тексты — без
// данных манифеста (ERR-07).

const EDITING = MemoryMessenger.editing().capabilities;
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

/** Операции сообщества есть, а тем нет. */
const NO_TOPIC: MessengerCapabilities = {
  ...EDITING,
  name: 'memory-no-topic',
  community: { signals: [], operations: ['exclude', 'approve'] },
};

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

const HEAD = 'CH-04: приложение miniConsole: уведомление miniUi/todo/placeNote';

/** Приложение `miniConsole` с уведомлениями `notifications` на мессенджере `capabilities`. */
const report = (
  capabilities: MessengerCapabilities,
  notifications = [PLACE],
  appNotifications = notifications,
) => {
  const scene = new UiScene({ screens: [], notifications, appNotifications });
  const built = ArchReport.of(
    scene.arch([
      new ChatGraphProvider({ apps: [{ app: scene.app, capabilities }] }),
    ]),
  );
  // Граф собран: иначе правила не проверялись бы и «молчит» ничего не значит.
  expect(built.rule('ARC-13')).toEqual([]);
  return built;
};

describe('CH-04: уведомление в место — только в приложении мессенджера с темами', () => {
  test.each([
    ['windowed без сообщества', WINDOWED, 'memory-windowed'],
    ['операции сообщества без topic', NO_TOPIC, 'memory-no-topic'],
  ])(
    '%s — строка CH-04 с приложением, уведомлением и мессенджером',
    (_, capabilities, name) => {
      const lines = report(capabilities).rule('CH-04');

      expect(lines).toHaveLength(1);
      expect(lines[0]).toStartWith(HEAD);
      expect(lines[0]).toContain(name);
    },
  );

  test('мессенджер с community.topic (editing) — CH-04 молчит', () => {
    expect(report(EDITING).rule('CH-04')).toEqual([]);
  });

  test('уведомление человека на мессенджере без тем — CH-04 молчит', () => {
    expect(report(WINDOWED, [PERSON]).rule('CH-04')).toEqual([]);
  });

  test('уведомление в место есть в наборе, но в приложение не входит — CH-04 молчит', () => {
    expect(report(WINDOWED, [PLACE], []).rule('CH-04')).toEqual([]);
  });

  test('в приложении и место, и человек — строка только о месте', () => {
    const lines = report(WINDOWED, [PLACE, PERSON]).rule('CH-04');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toStartWith(HEAD);
  });

  test('строка не содержит данных манифеста: подписи, описания, UC и поле входа (ERR-07)', () => {
    const [line] = report(WINDOWED).rule('CH-04');

    expect(line).toBeDefined();
    for (const text of [PLACE.label, PLACE.description, 'getTask', 'taskId']) {
      expect(line?.slice(HEAD.length)).not.toContain(text);
    }
  });
});

describe('CH-04: границы приложений', () => {
  test('два приложения с одним уведомлением: нарушение только у мессенджера без тем', () => {
    const scene = new UiScene({ screens: [], notifications: [PLACE] });
    const second = UiAppDef.define({
      name: 'secondConsole',
      label: 'Второе приложение',
      description: 'Второе приложение той же сцены.',
      set: scene.set,
      channel: 'mini-channel',
      stories: [],
      notifications: [PLACE],
      entries: {},
    });
    const built = ArchReport.of(
      UiScene.appOf(
        scene.set,
        [scene.app, second],
        [
          new ChatGraphProvider({
            apps: [
              { app: scene.app, capabilities: EDITING },
              { app: second, capabilities: WINDOWED },
            ],
          }),
        ],
      ),
    );
    const found = built.rule('CH-04');

    expect(built.rule('ARC-13')).toEqual([]);
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith(
      'CH-04: приложение secondConsole: уведомление miniUi/todo/placeNote',
    );
  });
});
