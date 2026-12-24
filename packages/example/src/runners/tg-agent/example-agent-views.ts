import { AppCodeLoaders } from 'dmg-ui';
import { agentChatViews, agentCodes } from 'dmg-ui/agent';
import { AppChatViews } from 'dmg-ui/chat-ui';
import { profileChatViews } from '../../frontend/profile/chat';
import { profileCodes } from '../../frontend/profile/logic';
import { todoCodes } from '../../frontend/todo/logic';
import { todoTelegramViews } from '../../frontend/todo/telegram';
import { usersChatViews } from '../../frontend/users/chat';
import { usersCodes } from '../../frontend/users/logic';
import { ExampleAgentUi } from '../../platform/ui/example-agent-ui.set';
import { ExampleAgentUiAppDef } from './example-agent.ui-app';

/** Сборка кода примера с агентом: модули учебного примера и модуль `agent`. */
export const exampleAgentCodes = (): AppCodeLoaders =>
  AppCodeLoaders.of(ExampleAgentUiAppDef, [
    todoCodes(),
    usersCodes(),
    profileCodes(),
    agentCodes(ExampleAgentUi),
  ]);

/** Сборка представлений примера с агентом под Telegram. */
export const exampleAgentViews = (): AppChatViews =>
  AppChatViews.of(ExampleAgentUiAppDef, [
    todoTelegramViews,
    usersChatViews,
    profileChatViews,
    agentChatViews(ExampleAgentUi),
  ]);
