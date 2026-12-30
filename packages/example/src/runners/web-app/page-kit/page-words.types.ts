/** Слова каркаса: своих у `PageFrame` нет, их даёт приложение. */
export type PageWords = Readonly<
  Record<
    | 'offline'
    | 'trying'
    | 'unsent'
    | 'dataAt'
    | 'signedOut'
    | 'outdated'
    | 'update'
    | 'open'
    | 'hide'
    | 'close'
    | 'unavailable'
    | 'later'
    | 'retry'
    | 'loading'
    | 'slow'
    | 'opens'
    | 'signIn'
    | 'absent'
    | 'home'
    | 'notes'
    | 'more'
    | 'hideAll'
    | 'onlyHere'
    | 'onScreen',
    string
  >
>;
