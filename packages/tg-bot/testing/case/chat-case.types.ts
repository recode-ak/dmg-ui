/** Фрагмент текста или подпись — одна или списком; каждая непустая. */
export type ChatText = string | readonly string[];

/**
 * Сдвиг часов вперёд: `+2d`, `+90m`, `+3h` (D-UI-210). Тип пропускает `+0d`
 * и `+-1d` — форму держит разбор (`ClockShift`, схема кейса, `world.clock`).
 */
export type ChatClockShift = `+${bigint}${'m' | 'h' | 'd'}`;

/**
 * Ожидания шага (D-UI-210) — по сообщениям чата `to`, пришедшим или
 * исправленным после шага; значения — литералы.
 */
export type ChatChecks = {
  /** Чей чат сверяется: ключ человека мира; по умолчанию — `who`. */
  readonly to?: string;
  /** Фрагмент есть в тексте одного из сообщений после шага. */
  readonly expect?: ChatText;
  /** Фрагмента нет ни в одном из них. */
  readonly absent?: ChatText;
  /** Кнопка с этой подписью есть в одном из них. */
  readonly expectBtn?: ChatText;
  /** Кнопки с этой подписью нет ни в одном из них. */
  readonly absentBtn?: ChatText;
  /** Мир: как `expect` — шаг уже осел; панель: ждать, пока фрагмент придёт. */
  readonly until?: ChatText;
};

/** Действия шага: человек пишет, жмёт, жмёт в старом сообщении, идёт путём; часы. */
type ChatActions = {
  readonly say: string;
  readonly press: string;
  /** Текст сообщения и подпись кнопки в нём (`pressIn` человека мира). */
  readonly pressIn: readonly [string, string];
  /** Вход (говорится) и нажатия живого места по очереди. */
  readonly path: readonly [string, string, ...string[]];
  readonly clock: ChatClockShift;
};

/** Ровно одно действие `K`: остальные — `never`. */
type ChatAction<K extends keyof ChatActions> = Pick<ChatActions, K> & {
  readonly [O in Exclude<keyof ChatActions, K>]?: never;
};

/** Шаг человека: кто действует, действие, ответ на нажатие — только у нажатия. */
type ChatPersonStep<K extends 'say' | 'press' | 'pressIn' | 'path'> =
  ChatChecks &
    ChatAction<K> & {
      /** Ключ человека мира; на панели смена `who` — `/persona`. */
      readonly who: string;
      /** Инструкция человеку на панели (dev-аккаунт в другой вкладке, клиенте или группе); мир исполняет действие. */
      readonly manual?: string;
      /** Фрагмент ответа на нажатие действующего. */
      readonly toast?: K extends 'say' ? never : string;
    };

/** Шаг часов: сдвиг вперёд; ожидания — только с `to`. */
type ChatClockStep = ChatChecks &
  ChatAction<'clock'> & {
    readonly who?: never;
    readonly manual?: never;
    readonly toast?: never;
  };

/** Шаг кейса — данные без логики (D-UI-210). */
export type ChatStep =
  | ChatPersonStep<'say'>
  | ChatPersonStep<'press'>
  | ChatPersonStep<'pressIn'>
  | ChatPersonStep<'path'>
  | ChatClockStep;

/** Кейс: заголовок и версия (по ним панель хранит замечания), шаги по порядку. */
export type ChatCase = {
  readonly title: string;
  readonly version: number;
  readonly steps: readonly ChatStep[];
};

/** Итог прогона кейса в мире: стенограмма с заголовком кейса. */
export type ChatWalk = {
  readonly transcript: string;
};
