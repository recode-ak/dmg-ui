import type { ChatStep, ChatText } from '../../testing/case/chat-case.types';
import { ChatStepLabel } from '../../testing/case/chat-step-label';
import type {
  LiveCheckKind,
  LiveProgress,
  LiveStepRecord,
} from './live-run.types';

/** Знак ожидания: сошлось, не сошлось, не проверено. */
export type LiveMark = 'ok' | 'bad' | 'wait';

/** Блок «ждём»: заголовок и строки; ожиданий нет — заголовок и есть всё. */
export type LiveExpectations = {
  readonly heading: string;
  readonly lines: readonly {
    readonly mark: LiveMark;
    readonly text: string;
  }[];
};

/** Имя персоны по ключу (`LiveRun.person`). */
export type LivePersonName = (key: string) => string | undefined;

/** Длина цитаты экрана, знаков. */
const QUOTE_MAX = 60;

/**
 * Слова панели живого прогона (R-84) — без DOM и часов: по шагу кейса, записи,
 * ходу и именам. `ChatStepLabel` общий с миром, эти слова — только панели.
 * @see packages/tg-bot/live/page/live-words.test.ts
 */
export class LiveWords {
  private constructor() {}

  /** Чего шаг ждёт (ждал) и что из этого сошлось; `record` — его запись. */
  static expectations(
    step: ChatStep,
    record: LiveStepRecord | undefined,
    person: LivePersonName,
  ): LiveExpectations {
    const passed = record?.status === 'done';
    const chat =
      step.to === undefined
        ? undefined
        : ` в чате «${person(step.to) ?? step.to}»`;
    const where =
      chat !== undefined
        ? chat
        : step.path === undefined ||
            (passed && LiveWords.reached(step, record) !== undefined)
          ? ''
          : ' в конце пути';
    const accepted = record?.status === 'accepted';
    // Засчитанный: человек сказал, что на экране верно, — не ✗, а ○.
    const missed = accepted ? ('wait' as const) : ('bad' as const);
    const lines =
      record?.checks?.map((c) => ({
        mark: c.ok ? ('ok' as const) : missed,
        text: LiveWords.wanted(c.kind, c.text),
      })) ??
      LiveWords.waits(step).map((text) => ({
        mark: passed ? ('ok' as const) : ('wait' as const),
        text,
      }));
    const wait = accepted ? 'Ждали' : 'Ждём';
    if (lines.length === 0) {
      const heading = passed
        ? record.silent
          ? `Нового ответа бота${chat ?? ''} панель не увидела — сверь экран сам.`
          : 'Бот ответил. Чего ждать, кейс не говорит — сверь экран сам.'
        : step.clock !== undefined
          ? `${wait}: бот подтвердит, что часы сдвинуты.`
          : `${wait}${where}: любой ответ бота. Чего именно, кейс не говорит — верно ли, решаешь ты.`;
      return { heading, lines };
    }
    const unchecked =
      record !== undefined && !passed && record.checks === undefined;
    const word = passed ? 'Ждали' : wait;
    const prefix = unchecked ? `Не проверено — ${word.toLowerCase()}` : word;
    return { heading: `${prefix}${where}:`, lines };
  }

  /**
   * Что пришло пройденному шагу: `came`, нет его — экран; ответа панель не
   * увидела (`silent`) — только что на экране; нечего — `undefined`.
   */
  static came(record: LiveStepRecord): string | undefined {
    if (record.silent) return LiveWords.onScreen(record);
    const { text, by } = record.came ?? { text: record.screen, by: 'text' };
    if (text === '') return undefined;
    const quote = LiveWords.quote(text);
    if (by === 'toast') return `Пришло: всплывающий ответ ${quote}`;
    return `Пришло: ${quote}${by === 'button' ? ' с этой кнопкой' : ''}`;
  }

  /** Строка над ожиданиями пройденного шага `path`; `record` — его запись. */
  static pathPassed(
    step: ChatStep,
    record?: LiveStepRecord,
  ): string | undefined {
    if (step.path === undefined) return undefined;
    const reached = LiveWords.reached(step, record);
    if (reached !== undefined) {
      return `Панель дошла до «${reached}», дальше только сверила экран.`;
    }
    const [entry, ...presses] = step.path;
    return `Путь пройден: ${entry} и ${LiveWords.presses(presses.length)}`;
  }

  /** Неудача: причина и экран; запись без причины и `checks` — её `error`. */
  static failure(record: LiveStepRecord): readonly string[] {
    const why =
      record.reason ?? (record.checks === undefined ? record.error : undefined);
    const screen = LiveWords.onScreen(record);
    return [
      ...(why === undefined ? [] : [why]),
      ...(screen === undefined ? [] : [screen]),
    ];
  }

  /** Инструкция шага `manual` в его карточке. */
  static byHand(instruction: string): string {
    return `Сделай вручную: ${instruction}`;
  }

  /** Подозрение на последнем нажатии перед неудачным — только при `stalled`. */
  static suspicion(step: ChatStep, record: LiveStepRecord): string | undefined {
    if (!record.trace?.stalled) return undefined;
    const last = step.path?.[record.trace.done - 1];
    return last === undefined
      ? undefined
      : `После «${last}» экран не сменился.`;
  }

  /** Подпись в списке: у `path` — «идёт до «…»» вместо всего хода. */
  static short(step: ChatStep, label: string): string {
    if (step.path === undefined) return label;
    const manual =
      step.manual === undefined ? '' : ChatStepLabel.manual(step.manual);
    const full = `${ChatStepLabel.path('', step.path)}${manual}`;
    if (!label.endsWith(full)) return label;
    return `${label.slice(0, -full.length)} идёт до «${step.path.at(-1)}»${manual}`;
  }

  /** Первая непустая строка в кавычках, до 60 знаков. */
  static quote(text: string): string {
    const line = text.split('\n').find((l) => l.trim() !== '') ?? '';
    const chars = Array.from(line.trim());
    const cut = chars.length > QUOTE_MAX ? '…' : '';
    return `«${chars.slice(0, QUOTE_MAX).join('')}${cut}»`;
  }

  /** «1 нажатие», «2 нажатия», «5 нажатий». */
  static presses(n: number): string {
    const form = new Intl.PluralRules('ru').select(n);
    const word =
      form === 'one' ? 'нажатие' : form === 'few' ? 'нажатия' : 'нажатий';
    return `${n} ${word}`;
  }

  /** Статус: шаг `n` из `total` впереди; `passed` — прошлый только что пройден. */
  static ahead(
    step: ChatStep,
    n: number,
    total: number,
    passed: boolean,
  ): string {
    const next = `Впереди шаг ${n} из ${total}`;
    if (step.path !== undefined) {
      const [entry, ...presses] = step.path;
      return `${next}: ${entry} и ${LiveWords.presses(presses.length)}.`;
    }
    return passed && n > 1 ? `Шаг ${n - 1} прошёл. ${next}.` : `${next}.`;
  }

  /** Статус идущего шага по ходу `progress`. */
  static running(
    step: ChatStep,
    n: number,
    total: number,
    progress: LiveProgress | undefined,
  ): string {
    const now = LiveWords.doing(step, progress);
    return `Делаю шаг ${n} из ${total}${now === '' ? '' : `: ${now}`}. Кнопки включатся, когда шаг закончится.`;
  }

  /**
   * Статус несошедшегося шага. Без сделанного действия (`acted`) «Повторить
   * действие» выключено — заново делает «Дальше».
   */
  static failed(step: ChatStep, n: number, acted = true): string {
    const again =
      step.path === undefined
        ? 'сделать заново'
        : `путь заново с ${step.path[0]}`;
    const ways = !acted
      ? `«Дальше» — ${again}`
      : step.manual !== undefined
        ? '«Дальше» — сверить ещё раз, «Повторить действие» — сделать вручную заново'
        : `«Повторить действие» — ${again}`;
    return `Шаг ${n} не сошёлся. ${ways}, «Засчитать» — если на экране всё верно.`;
  }

  /** Статус, пока фокус в поле замечания к шагу `note`, а на очереди шаг `n`. */
  static writing(note: number, n: number): string {
    return `Пишешь замечание к шагу ${note}. Шаг ${n} подождёт: «Дальше» — мышью или после Esc.`;
  }

  /** До какого действия дошёл прерванный `path`; пройден весь или не `path` — `undefined`. */
  private static reached(
    step: ChatStep,
    record: LiveStepRecord | undefined,
  ): string | undefined {
    const done = record?.trace?.done;
    return done === undefined || done >= (step.path?.length ?? 0)
      ? undefined
      : step.path?.[done - 1];
  }

  private static onScreen(record: LiveStepRecord): string | undefined {
    return record.screen === ''
      ? undefined
      : `На экране: ${LiveWords.quote(record.screen)}`;
  }

  private static doing(
    step: ChatStep,
    progress: LiveProgress | undefined,
  ): string {
    if (progress === undefined || progress.phase === 'persona') return '';
    if (progress.phase === 'check') return 'жду ответа';
    if (step.path === undefined) return '';
    const [entry, ...presses] = step.path;
    if (progress.done === 0) return `пишу ${entry}`;
    return progress.done > presses.length
      ? 'жду ответа'
      : `нажатие ${progress.done} из ${presses.length}`;
  }

  /** Ожидания шага словами — в порядке `LiveCheckKind`. */
  private static waits(step: ChatStep): string[] {
    const each = (kind: LiveCheckKind, value: ChatText | undefined) =>
      (value === undefined ? [] : [value].flat()).map((text) =>
        LiveWords.wanted(kind, text),
      );
    return [
      ...each('expect', step.expect),
      ...each('until', step.until),
      ...each('expectBtn', step.expectBtn),
      ...each('toast', step.toast),
      ...each('absent', step.absent),
      ...each('absentBtn', step.absentBtn),
    ];
  }

  private static wanted(kind: LiveCheckKind, text: string): string {
    const words: Record<LiveCheckKind, string> = {
      expect: `текст «${text}»`,
      until: `текст «${text}» — может идти до 30 секунд`,
      expectBtn: `кнопка «${text}»`,
      toast: `всплывающий ответ «${text}»`,
      absent: `текста «${text}» нет`,
      absentBtn: `кнопки «${text}» нет`,
    };
    return words[kind];
  }
}
