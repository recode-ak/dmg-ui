import { PlugLines, ScreenPresenter } from 'dmg-ui/chat-ui';
import { ProfileSummaryScreenDef } from '../../../../platform/ui';
import { AccountStatus } from '../../../users/chat/public';

/**
 * Профиль в диалоге: заголовок, состояние своей учётной записи и разделы
 * других модулей — абзацем каждый (строки показа вклада); кнопки вариантов
 * раздела рисует беседа.
 */
export const ProfileSummaryView = ScreenPresenter.for(
  ProfileSummaryScreenDef,
  ({ data }) =>
    data === undefined
      ? ProfileSummaryScreenDef.label
      : [
          [ProfileSummaryScreenDef.label, AccountStatus.line(data.active)],
          ...data.sections.map((section) => PlugLines.of(section)),
        ]
          .map((lines) => lines.join('\n'))
          .join('\n\n'),
);
