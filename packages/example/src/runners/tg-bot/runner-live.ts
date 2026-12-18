import { liveWalk } from 'dmg-ui/tg-bot/live';
import { assignCase } from './assign-case';

// Живой прогон учебного кейса (D-UI-214): `bun run example:tg:live` печатает
// скрипт панели. Агент вставляет его во вкладку web Telegram с открытым чатом
// учебного бота в dev-режиме (`EXAMPLE_TG_DEV`, README) — `javascript_tool`;
// итог прогона во вкладке — `dmgLive.report()`.

console.log(liveWalk(assignCase));
