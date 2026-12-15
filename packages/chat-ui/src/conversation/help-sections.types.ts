import type { AnyUiAppDef } from 'dmg-ui';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import type { AppChatViews } from '../view/app-chat-views';

// Разделы справки о беседе: что знает беседа о себе — кнопки, ввод, «Ещё»,
// сообщения по инициативе и команды мессенджера.

/** Ключ раздела справки о беседе; порядок разделов — порядок этого списка. */
export type HelpSectionKey =
  | 'buttons'
  | 'input'
  | 'more'
  | 'notices'
  | 'commands';

/** Строка раздела: по ключу продукт задаёт свой текст. */
export type HelpSectionLine = {
  readonly key: string;
  readonly text: string;
};

/** Раздел справки о беседе: ключ, подпись и строки по порядку. */
export type HelpSection = {
  readonly key: HelpSectionKey;
  readonly label: string;
  readonly lines: readonly HelpSectionLine[];
};

/** Из чего собираются разделы: приложение, представления, мессенджер и спека бесед. */
export type HelpSectionsSpec = {
  readonly app: AnyUiAppDef;
  readonly views: AppChatViews;
  readonly capabilities: MessengerCapabilities;
  /** Вход «в начало»; по умолчанию `CONVERSATION_HOME`. */
  readonly home?: string;
  /** Беседа выдаёт ссылки на экран (`ConversationsSpec.links` задан). */
  readonly links: boolean;
};
