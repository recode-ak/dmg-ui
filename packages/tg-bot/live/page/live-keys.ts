/** Нажатие клавиши глазами раскладки: `key`, `code`, модификаторы, фокус в поле замечания. */
export type LiveKeyPress = {
  readonly key: string;
  readonly code: string;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
  /** Автоповтор зажатой клавиши (`KeyboardEvent.repeat`). */
  readonly repeat: boolean;
  /** Фокус — в поле замечания панели. */
  readonly inNote: boolean;
  /** Поле замечания пусто (без пробелов). */
  readonly noteEmpty: boolean;
};

/** Что раскладке нужно знать о прогоне. */
export type LiveKeyState = {
  readonly broken: boolean;
  readonly ready: boolean;
  readonly running: boolean;
  readonly canNext: boolean;
  /** Шаг начат: действие сделано, шаг ждёт человека или сверка не сошлась. */
  readonly canAccept: boolean;
  readonly canRepeat: boolean;
  /** Путь текущего шага пройден не до конца. */
  readonly paused: boolean;
  readonly done: boolean;
};

/** Действие панели по сочетанию. */
export type LiveKeyCommand =
  | 'ping'
  | 'next'
  | 'all'
  | 'accept'
  | 'repeat'
  | 'fold'
  | 'note'
  | 'back'
  | 'save'
  | 'leave'
  | 'notePrev'
  | 'noteNext';

/**
 * Итог раскладки: не своё сочетание (`none` — событие идёт дальше), своё и
 * действие, своё и недоступно (`blocked` — почему), своё и игнор (шаг идёт).
 */
export type LiveKeyAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'ignore' }
  | { readonly kind: 'blocked'; readonly why: string }
  | { readonly kind: 'do'; readonly command: LiveKeyCommand };

const NONE: LiveKeyAction = { kind: 'none' };
const IGNORE: LiveKeyAction = { kind: 'ignore' };
const run = (command: LiveKeyCommand): LiveKeyAction => ({
  kind: 'do',
  command,
});
const blocked = (why: string): LiveKeyAction => ({ kind: 'blocked', why });

/**
 * Горячие клавиши панели живого прогона (D-UI-214): Ctrl (на macOS — Cmd)
 * +Enter — главное действие или сохранить замечание, +Space — в замечание и
 * обратно, +Shift+Enter — «Засчитать», +Alt+Enter — «Весь шаг»,
 * +Alt+Shift+Enter — «Повторить действие», +«.» (по месту клавиши, `code`) —
 * свернуть; в поле замечания Esc —
 * выйти, Alt+↑/↓ — шаг замечания. Автоповтор своего сочетания поглощается
 * без действия: зажатое не делает шаги подряд.
 */
export class LiveKeys {
  /** Подсказка внизу панели. */
  static readonly HINT =
    'Ctrl+Enter — дальше · Ctrl+Alt+Enter — весь шаг · Ctrl+Space — замечание · Ctrl+Shift+Enter — засчитать · Ctrl+Alt+Shift+Enter — повторить · Ctrl+. — свернуть';
  /** Она же, пока фокус в поле замечания. */
  static readonly NOTE_HINT =
    'Ctrl+Enter — сохранить · Esc — выйти из поля · Alt+↑/↓ — другой шаг';

  private constructor() {}

  static action(press: LiveKeyPress, state: LiveKeyState): LiveKeyAction {
    const action = LiveKeys.decide(press, state);
    return press.repeat && action.kind !== 'none' ? IGNORE : action;
  }

  private static decide(
    press: LiveKeyPress,
    state: LiveKeyState,
  ): LiveKeyAction {
    const mod = press.ctrl || press.meta;
    if (press.inNote && !mod && !press.shift) {
      if (press.key === 'Escape' && !press.alt) return run('leave');
      if (press.alt && press.key === 'ArrowUp') return run('notePrev');
      if (press.alt && press.key === 'ArrowDown') return run('noteNext');
    }
    if (!mod) return NONE;
    if (press.code === 'Space' && !press.shift && !press.alt) {
      return run(press.inNote ? 'back' : 'note');
    }
    if (press.code === 'Period' && !press.shift && !press.alt) {
      return run('fold');
    }
    if (press.key !== 'Enter') return NONE;
    if (press.inNote && !press.shift && !press.alt) {
      return run(press.noteEmpty ? 'leave' : 'save');
    }
    if (state.broken) return blocked('разметка web Telegram сменилась');
    if (state.running) return IGNORE;
    if (!press.shift && !press.alt && !state.ready) return run('ping');
    const why = LiveKeys.unavailable(state);
    if (why !== undefined) return blocked(why);
    return LiveKeys.enter(press, state);
  }

  /** Доступное сочетание с Enter: модификаторы выбирают действие. */
  private static enter(
    press: LiveKeyPress,
    state: LiveKeyState,
  ): LiveKeyAction {
    if (press.shift && press.alt) {
      return state.canRepeat
        ? run('repeat')
        : blocked('действие шага ещё не сделано');
    }
    if (press.shift) {
      if (state.paused) {
        return blocked('путь ещё не пройден — «Дальше» или «Весь шаг»');
      }
      return state.canAccept
        ? run('accept')
        : blocked('шаг ещё не начат — сначала «Дальше»');
    }
    return run(press.alt ? 'all' : 'next');
  }

  /** Почему «Дальше», «Засчитать» и повтор недоступны; доступны — `undefined`. */
  private static unavailable(state: LiveKeyState): string | undefined {
    if (!state.ready) return 'сначала «Бот отвечает?»';
    if (state.done) return 'кейс пройден';
    if (!state.canNext) return 'прогон снят';
    return undefined;
  }
}
