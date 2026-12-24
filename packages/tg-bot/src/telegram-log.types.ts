/** Операция порта мессенджера — в записи лога. */
export type TelegramOperation =
  | 'show'
  | 'update'
  | 'retire'
  | 'notify'
  | 'publishMenu'
  | 'exclude'
  | 'approve'
  | 'decline'
  | 'invite'
  | 'createTopic'
  | 'renameTopic'
  | 'deleteTopic'
  | 'writeTopic'
  | 'leftNotice'
  | 'erase'
  | 'busy';
