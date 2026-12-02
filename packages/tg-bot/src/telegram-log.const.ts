/** Источник записей лога пакета Telegram. */
export const LOG_SOURCE = 'tg-bot';

/** Тексты записей лога: без данных собеседника. */
export const LOG_TEXTS = {
  badPeer: 'собеседник не личный чат: вызова Bot API нет',
  badCallbackData: 'callback_data длиннее предела Bot API: вызова нет',
  badUrl: 'адрес кнопки-ссылки небезопасен: кнопки нет',
  badHandle: 'handle сообщения не message_id',
  refused: 'Bot API отказал',
  failed: 'сбой транспорта Bot API',
  badResult: 'ответ Bot API не по схеме',
  badUpdate: 'апдейт не по схеме: сигнала нет',
  refusedUpdate: 'апдейт вне диалога: сигнала нет',
  signalFailed: 'узел бесед или сообщества бросил на сигнале',
  badTarget: 'группа или участник не по формату: вызова Bot API нет',
  badTopic:
    'handle темы не по формату `<chat_id>:<thread_id>`: вызова Bot API нет',
  foreignTopic: 'handle темы из другой группы: вызова Bot API нет',
  generalTopic:
    'тема General не переименовывается и не удаляется: вызова Bot API нет',
  notDeclared: 'операция не объявлена мессенджером: вызова Bot API нет',
  wrongBot: 'id бота не совпадает: сигнала нет',
  badClock: 'часы сервера не в секундах Unix или сбиты: бана нет',
  migrated: 'группа перенесена в супергруппу: операция не прошла',
} as const;
