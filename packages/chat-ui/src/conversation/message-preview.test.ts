import { describe, expect, test } from 'bun:test';
import { Trace } from 'dmg-core';
import { MemoryLogger, testUuid } from 'dmg-core/testing';
import { TaskEvents } from 'dmg-core/testing/example';
import { type RenderContext, ScreenPreview } from 'dmg-ui';
import {
  ExampleDialogUiAppDef,
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TASK_A,
  TaskAssignedNotificationDef,
  TaskListScreenDef,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import { RuntimeKit, testRenderContext } from 'dmg-ui/testing/fixtures';
import { MemoryMessenger } from '../../testing';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import { DialogTraces } from '../dialog/dialog-traces';
import { PlainText } from '../message/plain-text';
import { TextBuilder } from '../message/text-builder';
import { LimitedMessenger } from '../messenger/limited-messenger';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { AppChatViews } from '../view/app-chat-views';
import { NotificationPresenter } from '../view/notification-presenter';
import type { NotificationRender } from '../view/view.types';
import { Conversation } from './conversation';
import { NOTICE_ACTIONS_ROW } from './conversation.const';
import { MessagePreview } from './message-preview';

// Уведомление без беседы (D-UI-183): кнопки превью раскладываются, как
// их раскладывает доставка беседы — ряд действий, переходы, ссылки наружу;
// без кнопок-ссылок у мессенджера — ссылки текстом (D-UI-168).

const previewOf = () =>
  new ScreenPreview({ set: ExampleUiSetDef, codes: exampleCodes() });

const sample = () =>
  previewOf().notification(TaskAssignedNotificationDef, 'sample');

const EXAMPLE_CONTEXT: RenderContext = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
};

const URL_A = `https://example.org/tasks/${TASK_A}`;

describe('MessagePreview — кнопки уведомления и подгонка, как у беседы', () => {
  test('действие — ряд действий, переход по payload — своей строкой, ссылка наружу — в links', async () => {
    const message = new MessagePreview(
      exampleDialogViews(),
      EDITING_CAPABILITIES,
    ).notification(await sample());

    expect(PlainText.of(message.text)).toContain('Хлеб');
    expect(message.options.map(({ label, row }) => ({ label, row }))).toEqual([
      { label: 'Выполнить', row: NOTICE_ACTIONS_ROW },
      { label: 'Назначенные мне', row: undefined },
    ]);
    expect(message.links).toEqual([{ label: 'Открыть задачу', url: URL_A }]);
    expect(message.options.every((o) => o.ref !== '')).toBe(true);
  });

  test('мессенджер без кнопок-ссылок — ссылка наружу уходит в текст', async () => {
    const { links: _links, ...rest } = EDITING_CAPABILITIES;
    const linkless: MessengerCapabilities = rest;

    const message = new MessagePreview(
      exampleDialogViews(),
      linkless,
    ).notification(await sample());

    expect(message.links ?? []).toEqual([]);
    expect(PlainText.of(message.text)).toContain('Открыть задачу');
  });

  test('сообщение подогнано под лимиты мессенджера (MessageFit)', async () => {
    const narrow: MessengerCapabilities = {
      ...EDITING_CAPABILITIES,
      options: {
        ...EDITING_CAPABILITIES.options,
        label: { max: 3, unit: 'grapheme' },
      },
    };

    const message = new MessagePreview(
      exampleDialogViews(),
      narrow,
    ).notification(await sample());

    expect(message.options[0]?.label.length).toBeLessThanOrEqual(3);
  });

  test('вид подогнан под лимиты мессенджера (MessageFit), как перед портом беседы', async () => {
    const narrow: MessengerCapabilities = {
      ...EDITING_CAPABILITIES,
      options: {
        ...EDITING_CAPABILITIES.options,
        label: { max: 3, unit: 'grapheme' },
      },
    };
    const view = await previewOf().screen(
      TaskListScreenDef,
      'full',
      EXAMPLE_CONTEXT,
    );

    const labels = new MessagePreview(exampleDialogViews(), narrow)
      .screen(view)
      .flatMap((message) => message.options.map((o) => o.label));

    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((label) => [...label].length <= 3)).toBe(true);
  });

  test('возможности не по схеме — бросок при сборке', () => {
    const broken = {
      ...EDITING_CAPABILITIES,
      options: { ...EDITING_CAPABILITIES.options, max: -1 },
    };

    expect(() => new MessagePreview(exampleDialogViews(), broken)).toThrow();
  });

  test('слова команд не по схеме — бросок при сборке', () => {
    const broken = {
      ...EDITING_CAPABILITIES,
      commands: { help: '/help', cancel: '', back: '/back', link: '/link' },
    } as unknown as MessengerCapabilities;

    expect(() => new MessagePreview(exampleDialogViews(), broken)).toThrow();
  });
});

/** Учебная сборка бесед с другим представлением уведомления «назначена задача». */
const assignedViews = (
  render: NotificationRender<typeof TaskAssignedNotificationDef>,
): AppChatViews =>
  AppChatViews.of(
    ExampleDialogUiAppDef,
    exampleDialogViews(ExampleDialogUiAppDef)
      .registries()
      .map((views) =>
        views.module === TodoUiModuleDef
          ? views.over([
              NotificationPresenter.for(TaskAssignedNotificationDef, render),
            ])
          : views,
      ),
  );

/** Сообщение уведомления, которое беседа доставила бы этим мессенджером. */
const delivered = async (
  views: AppChatViews,
  messenger: MemoryMessenger,
  data: unknown,
) => {
  const kit = new RuntimeKit();
  const logger = new MemoryLogger();
  const conversation = new Conversation({
    app: ExampleDialogUiAppDef,
    runtime: kit.runtime,
    actions: kit.actions,
    contexts: { context: async () => testRenderContext },
    traces: new DialogTraces(() => 'r-1'),
    views,
    messenger: new LimitedMessenger({ port: messenger, logger }),
    logger,
    peer: 'peer-a',
    person: testUuid(1),
    home: 'start',
    epochs: () => 'nt001',
  });
  await conversation.notify({
    notification: 'exampleUi/todo/taskAssigned',
    recipient: testUuid(1),
    data,
    links: [{ screen: 'exampleUi/todo/assignedTasks', params: {} }],
    actions: [],
    outlinks: [{ name: 'details', link: URL_A }],
    cause: { event: TaskEvents.assigned.name, eventId: 'e-1' },
    trace: Trace.fromEvent({ eventId: 'e-1', correlationId: 'r-1' }).toJSON(),
  });
  return messenger.chat('peer-a').at(-1)?.message;
};

describe('MessagePreview — оформленный вид, как у доставки', () => {
  const views = assignedViews(({ title }) =>
    new TextBuilder().text('Задача: ').bold(title).build(),
  );
  const { links: _links, ...linkless } = EDITING_CAPABILITIES;
  const max = EDITING_CAPABILITIES.textWithOptions.max;

  test.each([
    ['с кнопками-ссылками', EDITING_CAPABILITIES, 'Хлеб'],
    ['без кнопок-ссылок', linkless, 'Хлеб'],
    ['длиннее лимита', EDITING_CAPABILITIES, 'я'.repeat(max + 100)],
  ])(
    '%s — текст и ссылки превью равны доставленным',
    async (_, capabilities, title) => {
      const preview = new MessagePreview(views, capabilities).notification({
        ...(await sample()),
        data: { title, taskUrl: URL_A },
        outlinks: [{ name: 'details', link: URL_A }],
      });
      const sent = await delivered(
        views,
        new MemoryMessenger({ capabilities, clock: () => 0 }),
        { title },
      );

      expect(preview.text).toContainEqual(
        expect.objectContaining({ styles: ['bold'] }),
      );
      expect(sent?.text).toStrictEqual(preview.text);
      expect(sent?.links).toEqual(preview.links);
    },
  );
});
