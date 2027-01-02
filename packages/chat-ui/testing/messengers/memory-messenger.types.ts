import type {
  CommunityPort,
  Message,
  MessageHandle,
  MessengerCapabilities,
  TopicHandle,
  UndeliveredReason,
} from 'dmg-ui/chat-ui';

/** Сборка подставного мессенджера. */
export type MemoryMessengerSpec = {
  readonly capabilities: MessengerCapabilities;
  /** Часы теста, мс; нужны окну инициативы (без таймеров). Нет — часы стоят на 0. */
  readonly clock?: () => number;
  /** Удаляет сообщения собеседника (член порта `erase`); нет — члена нет, как у мессенджера, который не удаляет. */
  readonly erase?: boolean;
  /** Показывает «ответ готовится» (член порта `busy`); нет — члена нет. */
  readonly busy?: boolean;
};

/** Операция порта — в записи недоставки. */
export type MemoryOperation =
  | 'show'
  | 'update'
  | 'retire'
  | 'answer'
  | 'notify'
  | 'erase';

/** Сообщение беседы глазами собеседника: последнее содержимое, число правок, уход и нажатый вариант. */
export type ChatLine = {
  readonly handle: MessageHandle;
  readonly message: Message;
  readonly edits: number;
  readonly retired: boolean;
  readonly chosen?: string;
};

/** Тема сообщества в хранилище подставного мессенджера. */
export type TopicLine = {
  readonly handle: TopicHandle;
  readonly title: string;
  readonly messages: readonly Message[];
};

/** Операция с темой — в записи журнала `topic`. */
export type MemoryTopicOperation =
  | 'createTopic'
  | 'renameTopic'
  | 'deleteTopic'
  | 'writeTopic';

/** Запись журнала подставного мессенджера. */
export type MessengerEntry =
  | {
      readonly op: 'sent';
      readonly via: 'show' | 'update' | 'notify';
      readonly peer: string;
      readonly handle: MessageHandle;
      readonly message: Message;
      /** Уведомление пришло без звука (`notify` с `silent`, D-UI-291). */
      readonly silent?: true;
    }
  | {
      readonly op: 'edited';
      readonly peer: string;
      readonly handle: MessageHandle;
      readonly message: Message;
    }
  | {
      readonly op: 'retired';
      readonly peer: string;
      readonly handle: MessageHandle;
      readonly message: Message;
      readonly chosen?: string;
    }
  | {
      readonly op: 'answered';
      readonly peer: string;
      readonly press: string;
      readonly text?: string;
    }
  | {
      /** Сообщение собеседника удалено (`erase`): handle — его входящего сообщения. */
      readonly op: 'erased';
      readonly peer: string;
      readonly handle: MessageHandle;
    }
  | {
      readonly op: 'undelivered';
      readonly via: MemoryOperation;
      readonly peer: string;
      readonly reason: UndeliveredReason;
    }
  | {
      /** Операция порта сообщества дошла (недоставка записи не даёт). */
      readonly op: 'community';
      readonly operation: keyof CommunityPort;
      readonly community: string;
      readonly member: string;
    }
  | {
      /** Операция с темой дошла (недоставка записи не даёт, D-UI-140). */
      readonly op: 'topic';
      readonly operation: MemoryTopicOperation;
      readonly community: string;
      readonly topic?: TopicHandle;
      readonly title?: string;
      readonly message?: Message;
    };
