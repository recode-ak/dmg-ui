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
    const where =
      step.to !== undefined
        ? ` в чате «${person(step.to) ?? step.to}»`
        : step.path !== undefined
          ? ' в конце пути'
          : '';
    const passed = record?.status === 'done';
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
        ? 'Бот ответил. Чего ждать, кейс не говорит — сверь экран сам.'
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

  /** Что пришло пройденному шагу: `came`, нет его — экран; нечего — `undefined`. */
  static came(record: LiveStepRecord): string | undefined {
    const { text, by } = record.came ?? { text: record.screen, by: 'text' };
    if (text === '') return undefined;
    const quote = LiveWords.quote(text);
    if (by === 'toast') return `Пришло: всплывающий ответ ${quote}`;
    return `Пришло: ${quote}${by === 'button' ? ' с этой кнопкой' : ''}`;
  }

  /** Строка над ожиданиями пройденного пути. */
  static pathPassed(step: ChatStep): string | undefined {
    if (step.path === undefined) return undefined;
    const [entry, ...presses] = step.path;
    return `Путь пройден: ${entry} и ${LiveWords.presses(presses.length)}`;
  }

  /** Неудача: причина и экран; запись без причины и `checks` — её `error`. */
  static failure(record: LiveStepRecord): readonly string[] {
    const why =
      record.reason ?? (record.checks === undefined ? record.error : undefined);
    return [
      ...(why === undefined ? [] : [why]),
      ...(record.screen === ''
        ? []
        : [`На экране: ${LiveWords.quote(record.screen)}`]),
    ];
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
    return passed ? `Шаг ${n - 1} прошёл. ${next}.` : `${next}.`;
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

  /** Статус несошедшегося шага. */
  static failed(step: ChatStep, n: number): string {
    const again =
      step.path === undefined
        ? 'сделать заново'
        : `путь заново с ${step.path[0]}`;
    return `Шаг ${n} не сошёлся. «Повторить действие» — ${again}, «Засчитать» — если на экране всё верно.`;
  }

  /** Статус, пока фокус в поле замечания к шагу `note`, а на очереди шаг `n`. */
  static writing(note: number, n: number): string {
    return `Пишешь замечание к шагу ${note}. Шаг ${n} подождёт: «Дальше» — мышью или после Esc.`;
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
