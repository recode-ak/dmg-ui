import { describe, expect, test } from 'bun:test';
import { AppCodeLoaders } from 'dmg-ui';
import { agentCodes } from 'dmg-ui/agent';
import { ChatExamples, ExampleLimits } from 'dmg-ui/chat-ui/testing';
import { TELEGRAM_CAPABILITIES } from 'dmg-ui/tg-bot';
import { profileCodes } from '../../frontend/profile/logic';
import { todoCodes } from '../../frontend/todo/logic';
import { usersCodes } from '../../frontend/users/logic';
import {
  ExampleAgentUi,
  ExampleAgentUiSetDef,
} from '../../platform/ui/example-agent-ui.set';
import { EXAMPLE_CONTEXT } from '../tg-bot/telegram-preview.const';
import { exampleAgentViews } from './example-agent-views';

describe('сборка представлений Telegram примера с агентом', () => {
  test('CH-01: примеры экранов в лимитах TELEGRAM_CAPABILITIES — нарушений нет', async () => {
    const examples = await ChatExamples.collect({
      set: ExampleAgentUiSetDef,
      codes: AppCodeLoaders.ofSet(ExampleAgentUiSetDef, [
        todoCodes(),
        usersCodes(),
        profileCodes(),
        agentCodes(ExampleAgentUi),
      ]),
      context: EXAMPLE_CONTEXT,
    });

    expect(
      new ExampleLimits(examples).check(
        exampleAgentViews(),
        TELEGRAM_CAPABILITIES,
      ),
    ).toEqual([]);
  });
});
