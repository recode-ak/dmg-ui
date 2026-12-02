/**
 * Описания отказов и текст броска подставного порта — как у Bot API.
 * «thread not found» и «TOPIC_NOT_MODIFIED» (D-UI-140) дословно не
 * подтверждены документацией: пакет сравнивает подстроку без учёта регистра.
 */
export const MEMORY_BOT_API_TEXTS = {
  notFound: 'Bad Request: message to edit not found',
  notModified:
    'Bad Request: message is not modified: specified new message content and reply markup are exactly the same as a current content and reply markup of the message',
  threadNotFound: 'Bad Request: message thread not found',
  topicNotModified: 'Bad Request: TOPIC_NOT_MODIFIED',
  thrown: 'сбой транспорта Bot API',
} as const;

/** Номер темы General в чате форума: темы подставного порта начинаются с 2. */
export const GENERAL_TOPIC = 1;
