// Вход dmg-ui/tg-bot/live: панель живого прогона (D-UI-214) — `liveWalk(case)`
// даёт текст скрипта для вкладки web Telegram с чатом dev-бота; итог прогона
// во вкладке — `dmgLive.report()` и хуки `dmgLive.on`. Только тестовый бот.

export { liveWalk } from './live-walk';
export type {
  LiveHooks,
  LiveNote,
  LiveReport,
  LiveStepRecord,
} from './page/live-run.types';
