import { describe, expect, test } from 'bun:test';
import { MessagePreview, PlainText } from 'dmg-ui/chat-ui';
import { ChatExamples, ExampleLimits } from 'dmg-ui/chat-ui/testing';
import { TELEGRAM_CAPABILITIES } from 'dmg-ui/tg-bot';
import { ExampleUiSetDef } from '../../platform/ui';
import { ExampleDialogUiAppDef } from '../dialog/example-dialog.ui-app';
import { exampleCodes } from '../example-codes';
import { exampleTelegramViews } from './example-telegram-views';
import { EXAMPLE_CONTEXT } from './telegram-preview.const';

// Сборка представлений учебного примера под Telegram на возможностях
// Telegram: лимиты примеров (CH-01) меряет тест на сборке приложения;
// примеры — с субъектом примеров (D-UI-99).

describe('сборка представлений Telegram учебного примера', () => {
  test('CH-01: перекрытие Telegram в лимитах TELEGRAM_CAPABILITIES — нарушений нет', async () => {
    const examples = await ChatExamples.collect({
      set: ExampleUiSetDef,
      codes: exampleCodes(),
      context: EXAMPLE_CONTEXT,
    });

    expect(
      new ExampleLimits(examples).check(
        exampleTelegramViews(ExampleDialogUiAppDef),
        TELEGRAM_CAPABILITIES,
      ),
    ).toEqual([]);
  });

  // Текстом справки владеет снимок: правка слов видна ревью.
  test('все карточки справки, как их увидит человек', () => {
    const { cards } = new MessagePreview(
      exampleTelegramViews(ExampleDialogUiAppDef),
      TELEGRAM_CAPABILITIES,
    ).help({ app: ExampleDialogUiAppDef });

    expect(
      cards.map(({ key, message }) => ({
        key,
        text: PlainText.of(message.text),
        buttons: message.options.map((option) => option.label),
      })),
    ).toMatchSnapshot();
  });
});
