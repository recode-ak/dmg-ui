/** Разобранный handle темы Telegram (D-UI-140): группа и номер темы в ней. */
export interface TelegramTopicHandle {
  readonly chat: number;
  readonly thread: number;
}
