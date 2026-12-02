import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import {
  GetTaskAssigneeUcDef,
  GetTaskUcDef,
  TaskEvents,
} from 'dmg-core/testing/example';
import {
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  NotificationCode,
  NotificationDef,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  type MessengerCapabilities,
  NotificationPresenter,
} from 'dmg-ui/chat-ui';
import { UiScene } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { ChatExamples, ExampleLimits, MemoryMessenger } from '../index';

// CH-01 для уведомления в место (D-UI-143): ссылок у него нет (UI-41), поэтому
// текст примера меряется по `text`, а не по `textWithOptions`, и число
// ссылок не нарушение. Пример собирает `ChatExamples` как у любого
// уведомления; меры `NotificationLimits` без правки.

const EDITING = MemoryMessenger.editing().capabilities;
const NODE = 'miniUi/todo/placeNote';

const PLACE = NotificationDef.define({
  name: 'placeNote',
  label: 'Поток завершён',
  description: 'Поток завершён — сообщение уходит в его тему.',
  event: TaskEvents.assigned,
  recipients: {
    from: 'place',
    uc: GetTaskUcDef,
    input: { taskId: 'taskId' },
    place: { community: 'community', topic: 'topic' },
  },
  reads: [GetTaskAssigneeUcDef],
  data: v.object({ title: v.string() }),
  examples: {
    sample: {
      label: 'Поток завершён',
      description: 'Поток закончился, сообщение уходит в его тему.',
      data: { title: 'Поток 7' },
    },
  },
});

class PlaceCode extends NotificationCode<typeof PLACE> {
  override async load() {
    return ok({ title: 'из load' });
  }
}

const scene = new UiScene({ screens: [], notifications: [PLACE] });
const EXAMPLES = await ChatExamples.collect({
  set: scene.set,
  codes: AppCodeLoaders.ofSet(scene.set, [
    CodeLoaders.of(scene.module, [
      CodeLoader.notification(PLACE, async () => new PlaceCode()),
    ]),
  ]),
});
const views = AppChatViews.of(scene.app, [
  ChatViews.of(scene.module, [
    NotificationPresenter.for(PLACE, ({ title }) => `Поток завершён: ${title}`),
  ]),
]);

/** Возможности с урезанными полями — подставной мессенджер теста. */
const tight = (
  over: Partial<MessengerCapabilities>,
): MessengerCapabilities => ({
  ...EDITING,
  name: 'memory-tight',
  ...over,
});

const check = (capabilities: MessengerCapabilities) =>
  new ExampleLimits(EXAMPLES).check(views, capabilities);

describe('ChatExamples — пример уведомления в место', () => {
  test('collect берёт данные примера: id уведомления, имя примера, данные', () => {
    expect(EXAMPLES.notifications()).toEqual([
      { id: NODE, name: 'sample', data: { title: 'Поток 7' } },
    ]);
  });
});

describe('CH-01: уведомление в место', () => {
  test('текст примера длиннее text — строка CH-01 с приложением, уведомлением и примером', () => {
    const lines = check(tight({ text: { max: 10, unit: 'codePoint' } }));

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^CH-01: приложение miniConsole: уведомление miniUi\/todo\/placeNote, пример sample: текст длиннее лимита text \(\d+ из 10 codePoint\)$/,
    );
  });

  test('textWithOptions тесный, а text просторный — нарушения нет: ссылок у места нет, мера по text', () => {
    expect(
      check(tight({ textWithOptions: { max: 5, unit: 'codePoint' } })),
    ).toEqual([]);
  });

  test('options.max тесный (1) — нарушения нет: ссылок у места нет, число ссылок не меряется', () => {
    expect(check(tight({ options: { ...EDITING.options, max: 1 } }))).toEqual(
      [],
    );
  });

  test('просторные возможности — нарушений нет, в строках нет текста примера (ERR-07)', () => {
    expect(check(EDITING)).toEqual([]);
    const lines = check(tight({ text: { max: 3, unit: 'codePoint' } }));
    expect(lines.join('\n')).not.toContain('Поток 7');
  });
});
