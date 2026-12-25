// Вход dmg-ui/tg-bot/testing: подставной порт Bot API в памяти и его типы —
// запись журнала, заданный отказ, сообщение чата глазами собеседника;
// построитель апдейтов личного чата и группы; мир сквозного теста бота и его
// человек (D-UI-209); язык кейса и итог его прогона (D-UI-210); сверка
// покрытия уведомлений (D-UI-212). Бот и проба учебного проекта — вход
// dmg-ui/example.

export { MemoryBotApi } from './bot-api/memory-bot-api';
export type {
  BotApiCall,
  BotApiCallOutcome,
  BotApiFailNext,
  BotChatLine,
} from './bot-api/memory-bot-api.types';
export type {
  ChatCase,
  ChatChecks,
  ChatClockShift,
  ChatStep,
  ChatText,
  ChatWalk,
} from './case/chat-case.types';
export { notificationCoverage } from './coverage/notification-coverage';
export type {
  NotificationCoverage,
  NotificationCoverageSpec,
} from './coverage/notification-coverage.types';
export { TestUpdates } from './updates/test-updates';
export type {
  TestChatMemberUpdate,
  TestGroupTextUpdate,
  TestJoinRequestUpdate,
  TestMyChatMemberUpdate,
  TestPressUpdate,
  TestTextEntity,
  TestTextUpdate,
} from './updates/test-updates.types';
export type { TelegramPerson } from './world/telegram-person';
export { TelegramWorld } from './world/telegram-world';
export type {
  TelegramPersonData,
  TelegramWorldIds,
  TelegramWorldNode,
  TelegramWorldPorts,
  TelegramWorldSpec,
} from './world/telegram-world.types';
