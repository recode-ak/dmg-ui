import type { ServerContext } from 'dmg-ui/server';
import type { MessengerPort } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';

// Доставка уведомления в место (D-UI-143): адресат — сообщество и тема, а не
// человек; ключ сообщества переводится в handle группы `handles`.

/** Сборка `CommunityNotices`: представления, мессенджер, перевод ключа и лог. */
export type CommunityNoticesSpec = {
  /** Представления приложения: текст уведомления берётся у них. */
  readonly views: AppChatViews;
  /** Тот же мессенджер, что у исполнителя сообщества: его возможности и порт. */
  readonly messenger: MessengerPort;
  /** Ключ домена сообщества → handle группы; `undefined` или пустая строка — не знаем. */
  readonly handles: (key: string) => Promise<string | undefined>;
  readonly logger: ServerContext['logger'];
};
