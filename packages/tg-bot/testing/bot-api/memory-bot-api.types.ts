import type {
  AnswerCallbackQueryParams,
  ApproveChatJoinRequestParams,
  BanChatMemberParams,
  BotApiResult,
  CreateForumTopicParams,
  DeclineChatJoinRequestParams,
  DeleteForumTopicParams,
  DeleteMessageParams,
  EditForumTopicParams,
  EditMessageReplyMarkupParams,
  EditMessageTextParams,
  InlineKeyboardButton,
  MessageEntity,
  SendChatActionParams,
  SendMessageParams,
  SetMyCommandsParams,
  UnbanChatMemberParams,
} from 'dmg-ui/tg-bot';

/** Запись журнала подставного порта: метод и параметры как есть. */
export type BotApiCall =
  | { readonly method: 'sendMessage'; readonly params: SendMessageParams }
  | {
      readonly method: 'editMessageText';
      readonly params: EditMessageTextParams;
    }
  | {
      readonly method: 'editMessageReplyMarkup';
      readonly params: EditMessageReplyMarkupParams;
    }
  | {
      readonly method: 'answerCallbackQuery';
      readonly params: AnswerCallbackQueryParams;
    }
  | {
      readonly method: 'setMyCommands';
      readonly params: SetMyCommandsParams;
    }
  | {
      readonly method: 'banChatMember';
      readonly params: BanChatMemberParams;
    }
  | {
      readonly method: 'unbanChatMember';
      readonly params: UnbanChatMemberParams;
    }
  | {
      readonly method: 'approveChatJoinRequest';
      readonly params: ApproveChatJoinRequestParams;
    }
  | {
      readonly method: 'declineChatJoinRequest';
      readonly params: DeclineChatJoinRequestParams;
    }
  | {
      readonly method: 'createForumTopic';
      readonly params: CreateForumTopicParams;
    }
  | {
      readonly method: 'editForumTopic';
      readonly params: EditForumTopicParams;
    }
  | {
      readonly method: 'deleteForumTopic';
      readonly params: DeleteForumTopicParams;
    }
  | {
      readonly method: 'deleteMessage';
      readonly params: DeleteMessageParams;
    }
  | {
      readonly method: 'sendChatAction';
      readonly params: SendChatActionParams;
    };

/** Исход вызова журнала: ответ порта (и отказ) или бросок. */
export type BotApiCallOutcome = BotApiResult<unknown> | 'thrown';

/** Отказ, который получит следующий вызов. */
export type BotApiFailNext = {
  readonly error_code: number;
  readonly description: string;
  readonly parameters?: {
    readonly retry_after?: number;
    readonly migrate_to_chat_id?: number;
  };
};

/** Сообщение чата глазами собеседника: последнее содержимое и число правок. */
export type BotChatLine = {
  readonly message_id: number;
  readonly text: string;
  readonly entities: readonly MessageEntity[];
  /** Строки кнопок; пусто — клавиатуры нет. */
  readonly keyboard: readonly (readonly InlineKeyboardButton[])[];
  readonly edits: number;
};

/** Сбой, заданный на следующий вызов. */
export type PlannedFailure =
  | { readonly kind: 'fail'; readonly failure: BotApiFailNext }
  | { readonly kind: 'throw'; readonly error: unknown };

/** Сообщение чата, которое правят на месте. */
export type StoredMessage = {
  message_id: number;
  text: string;
  entities: readonly MessageEntity[];
  keyboard: readonly (readonly InlineKeyboardButton[])[];
  edits: number;
};

/** Тема форума в хранилище подставного порта: номер, название и сообщения. */
export type StoredTopic = {
  message_thread_id: number;
  name: string;
  messages: StoredMessage[];
};

/** Тема чата глазами теста: номер, название и сообщения темы. */
export type TopicLine = {
  readonly message_thread_id: number;
  readonly name: string;
  readonly messages: readonly BotChatLine[];
};
