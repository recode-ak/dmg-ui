import type { ServerContext } from 'dmg-ui/server';
import type { MessengerPort } from '../messenger/messenger.types';

// Прямой вызов тем сообщества (D-UI-140): операции над темой по ключу домена,
// без реакции и без узла графа.

/** Операция с темой — в записи лога; в `CommunityOperation` их нет (D-UI-140). */
export type TopicOperation = 'createTopic' | 'renameTopic' | 'deleteTopic';

/** Сборка вызова тем: мессенджер, перевод ключа сообщества в handle группы и лог. */
export type CommunityTopicsSpec = {
  /** Тот же мессенджер, что у исполнителя сообщества: его возможности и порт. */
  readonly messenger: MessengerPort;
  /** Ключ домена сообщества → handle группы; `undefined` или пустая строка — не знаем. */
  readonly handles: (key: string) => Promise<string | undefined>;
  readonly logger: ServerContext['logger'];
};
