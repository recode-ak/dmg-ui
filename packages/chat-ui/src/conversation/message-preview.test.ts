import { describe, expect, test } from 'bun:test';
import { type RenderContext, ScreenPreview } from 'dmg-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TASK_A,
  TaskAssignedNotificationDef,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import { PlainText } from '../message/plain-text';
import type { MessengerCapabilities } from '../messenger/messenger.types';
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
