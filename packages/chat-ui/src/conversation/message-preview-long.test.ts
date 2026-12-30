import { describe, expect, test } from 'bun:test';
import { type InstanceView, ScreenPreview } from 'dmg-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
  TaskListScreenDef,
} from 'dmg-ui/example';
import { testRenderContext } from 'dmg-ui/testing/fixtures';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import { PlainText } from '../message/plain-text';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { VIEW_TEXTS } from '../view/view.const';
import { MessagePreview } from './message-preview';

// Превью вида с длинным текстом под шапкой слоя — как показ беседы: конец
// текста не режется.

describe('MessagePreview — длинный текст под шапкой', () => {
  test('шапка заместителя не помещается — отдельным сообщением, конец цел', async () => {
    const view: InstanceView = await new ScreenPreview({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
    }).screen(TaskListScreenDef, 'full', testRenderContext);
    const own = new MessagePreview(
      exampleDialogViews(),
      EDITING_CAPABILITIES,
    ).screen(view);
    const text = own.map((message) => PlainText.of(message.text)).join('');
    // Предел — ровно длина текста экрана: над ним уже ничего не помещается.
    const limit = { max: text.length, unit: 'utf16' as const };
    const tight: MessengerCapabilities = {
      ...EDITING_CAPABILITIES,
      text: limit,
      textWithOptions: limit,
    };

    const messages = new MessagePreview(exampleDialogViews(), tight).screen({
      ...view,
      context: { ...testRenderContext, delegate: true },
    });

    expect(messages.map((message) => PlainText.of(message.text))).toEqual([
      `(${VIEW_TEXTS.delegate})`,
      text,
    ]);
    expect(messages[0]?.options).toEqual([]);
  });
});
