import type { ChatCase } from '../../testing/case/chat-case.types';

/** Кнопка сообщения глазами панели; кнопка-ссылка не нажимается. */
export type LiveButton = { readonly label: string; readonly link: boolean };

/** Сообщение ленты: id ленты, текст с пометкой адресата, кнопки рядами, своё (`out`) или бота. */
export type LiveMessage = {
  readonly id: string;
  readonly text: string;
  readonly rows: readonly (readonly LiveButton[])[];
  readonly out: boolean;
};

/**
 * Чат web Telegram глазами исполнителя кейса (D-UI-214); разметку знает
 * помощник чата. Пропавший элемент разметки — исключение с его именем.
 */
export type LiveChat = {
  messages(): readonly LiveMessage[];
  send(text: string): Promise<void>;
  /** Нажатие кнопки с подписью `label` (без эмодзи) в сообщении `id`; нет такой — `false`. */
  press(id: string, label: string): boolean;
  /** Текст всплывающего ответа; нет — пустая строка. */
  toast(): string;
  /** Заголовок открытого чата: по нему панель держит чат прогона. */
  title(): string;
  /** Селекторы сообщения — для текста неудачи, когда своё сообщение не видно. */
  readonly markup: string;
  /** Селектор ленты — для текста неудачи, когда после отправки в ленте ничего нового. */
  readonly feed: string;
};

/** Часы панели: в браузере — `Date.now` и `setTimeout`, в тесте — заданные. */
export type LiveTime = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

/** Хранилище вкладки (`localStorage`). */
export type LiveStore = {
  read(key: string): string | null;
  write(key: string, value: string): void;
};

/** Тексты dev-режима (D-UI-213), которые панель шлёт и узнаёт; шаблоны — с `{key}`, `{name}`. */
export type LiveTexts = {
  /** `/persona`. */
  readonly persona: string;
  /** Первая строка списка персон. */
  readonly list: string;
  /** Первая строка списка прежних версий dev-режима. */
  readonly listBefore: string;
  /** Ответ смены персоны: `{name}`, `{key}`. */
  readonly switched: string;
  /** Пометка адресата первой строкой: `{name}` и перевод строки. */
  readonly mark: string;
  /** `/clock`. */
  readonly clock: string;
  /** Начало первой строки ответа `/clock` после сдвига. */
  readonly clockStatus: string;
  /** Строка ответа `/clock`, когда колбэк сдвига продукта упал. */
  readonly clockFailed: string;
};

/** Что скрипт `liveWalk` передаёт панели. */
export type LiveConfig = {
  readonly case: ChatCase;
  readonly texts: LiveTexts;
};

/** Итог шага: пройден, не прошёл, засчитан человеком. */
export type LiveStatus = 'done' | 'failed' | 'accepted';

/** Вид ожидания шага; порядок значений — порядок строк в `checks`. */
export type LiveCheckKind =
  | 'expect'
  | 'until'
  | 'expectBtn'
  | 'toast'
  | 'absent'
  | 'absentBtn';

/** Итог одного ожидания; у `absent` и `absentBtn` `ok` — фрагмента или кнопки нет. */
export type LiveCheck = {
  readonly kind: LiveCheckKind;
  readonly text: string;
  readonly ok: boolean;
};

/** На чём сошлось ожидание: текст сообщения или всплывающего ответа. */
export type LiveCame = {
  readonly text: string;
  readonly by: 'text' | 'button' | 'toast';
};

/** Ход `path` за нажатие «Дальше»: одно действие и пауза или весь путь. */
export type LiveMode = 'one' | 'all';

/**
 * Ход пути: сколько действий удалось (вход — первое); `stalled` — нажатие не
 * вышло (или бот не ответил на действие перед паузой), а живое место с
 * прошлого действия не сменилось.
 */
export type LiveTrace = { readonly done: number; readonly stalled?: boolean };

/** Что делает идущий шаг и сколько действий удалось; не в отчёте и не в хранении. */
export type LiveProgress = {
  readonly phase: 'persona' | 'act' | 'check';
  readonly done: number;
};

/** Запись шага: номер (0 — «бот отвечает»), подпись, персона, итог, экран и кнопки после шага. */
export type LiveStepRecord = {
  readonly n: number;
  readonly label: string;
  readonly who?: string;
  readonly status: LiveStatus;
  readonly error?: string;
  readonly screen: string;
  readonly buttons: readonly string[];
  readonly toast?: string;
  /** Нет у шага без ожиданий и когда до сверки не дошло. */
  readonly checks?: readonly LiveCheck[];
  /** Нет — панель берёт `screen`. */
  readonly came?: LiveCame;
  /** Шаг пройден, а панель не увидела ответа на последнее действие; у часов поля нет — их ответ проверен действием. */
  readonly silent?: true;
  /** Только у `path`. */
  readonly trace?: LiveTrace;
  /** Почему не вышло действие, коротко; неудачу сверки показывают `checks`. */
  readonly reason?: string;
};

/** Замечание человека к шагу: экран и кнопки — того шага. */
export type LiveNote = {
  readonly step: number;
  readonly label: string;
  readonly who?: string;
  readonly screen: string;
  readonly buttons: readonly string[];
  readonly comment: string;
  /** Действие пути, после которого открыт экран: замечание на недошедшем пути. */
  readonly after?: string;
};

/** Замечание без слов человека. */
export type LiveSpot = Omit<LiveNote, 'comment'>;

/** Место замечания, взятое раньше: шаг и число сделанных действий его пути. */
export type LivePlace = { readonly step: number; readonly done?: number };

/** Итог прогона для агента: `ready` — проверка «бот отвечает» в этом встраивании прошла. */
export type LiveReport = {
  readonly title: string;
  readonly version: number;
  readonly ready: boolean;
  readonly done: number;
  readonly total: number;
  readonly steps: readonly LiveStepRecord[];
  readonly notes: readonly LiveNote[];
};

/** Хуки — единственный выход панели наружу, кроме `report()`. */
export type LiveHooks = {
  step: (record: LiveStepRecord) => void;
  note: (note: LiveNote) => void;
  finish: (report: LiveReport) => void;
};

/** Что видно на месте шага в списке панели. */
export type LiveStepState =
  | LiveStatus
  | 'current'
  | 'paused'
  | 'waiting'
  | 'pending';
