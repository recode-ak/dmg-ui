import type { ChatStep } from '../../testing/case/chat-case.types';
import { LiveParts } from './live-parts';
import type { LiveRun } from './live-run';
import type { LiveStepRecord, LiveStepState } from './live-run.types';
import { type LiveExpectations, LiveWords } from './live-words';

/** Что нужно списку шагов, кроме прогона. */
export type LiveStepsView = {
  readonly run: LiveRun;
  readonly steps: readonly ChatStep[];
  /** Пройденные, раскрытые или свёрнутые кликом; живёт в памяти панели. */
  readonly opened: ReadonlyMap<number, boolean>;
  /** Шаг, к которому запишется замечание. */
  readonly pin: number;
  /** Фокус — в поле замечания. */
  readonly writing: boolean;
};

/** Ход пути: сколько нажато и что с действием под номером `pressed`. */
type LiveHops = {
  readonly pressed: number;
  readonly at?: 'now' | 'bad';
  /** Нажатое, после которого экран не сменился. */
  readonly doubt?: number;
};

type LiveHop = 'done' | 'now' | 'bad' | 'doubt' | 'ahead';
/** Что видно у шага в списке: идущий отличается от следующего. */
type LiveCard = LiveStepState | 'running';

/**
 * Список шагов панели (R-84): строка или карточка, ход пути, ожидания,
 * указатель «что сделает „Дальше“», метка замечания. Слова — `LiveWords`.
 * @see browser/live-panel.browser.test.ts
 */
export class LiveSteps {
  /** Знак шага и его слово — подсказка у строки. */
  private static readonly SIGNS: Readonly<
    Record<LiveCard, { readonly sign: string; readonly word: string }>
  > = {
    running: { sign: '▶', word: '▶ идёт' },
    done: { sign: '✓', word: '✓ пройден' },
    failed: { sign: '✗', word: '✗ не сошёлся' },
    accepted: { sign: '≈', word: '≈ засчитан вручную' },
    current: { sign: '▶', word: '▶ следующий' },
    paused: { sign: '▶', word: '▶ на паузе' },
    waiting: { sign: '…', word: '… ждёт тебя' },
    pending: { sign: '·', word: '· впереди' },
  };

  /** Полоса и фон карточки. */
  private static readonly CARDS: Readonly<
    Record<Exclude<LiveCard, 'pending'>, readonly [string, string]>
  > = {
    done: ['#1b7a3a', '#f0f8f2'],
    accepted: ['#59636d', '#f5f6f8'],
    current: ['#1a66c9', '#edf4fd'],
    paused: ['#1a66c9', '#edf4fd'],
    running: ['#1a66c9', '#edf4fd'],
    waiting: ['#1a66c9', '#edf4fd'],
    failed: ['#b3261e', '#fdf0ef'],
  };

  private static readonly HOPS: Readonly<
    Record<LiveHop, readonly [string, string, string]>
  > = {
    done: [
      '› ',
      'сделано',
      'color:#59636d;border-color:#c3cad1;background:#eef1f4',
    ],
    now: [
      '● ',
      'идёт сейчас',
      'color:#fff;border-color:#1a66c9;background:#1a66c9',
    ],
    bad: [
      '✗ ',
      'не вышло',
      'color:#fff;border-color:#b3261e;background:#b3261e',
    ],
    doubt: [
      '? ',
      'экран не сменился',
      'color:#8a5a00;border-color:#d79a1e;background:#ffe9b8',
    ],
    ahead: [
      '',
      'впереди',
      'color:#59636d;border-color:#c3cad1;background:#fff',
    ],
  };

  private constructor() {}

  /** Строки списка от шага 0; место строки — её номер. */
  static items(doc: Document, view: LiveStepsView): HTMLElement[] {
    return Array.from({ length: view.run.total + 1 }, (_, n) =>
      LiveSteps.item(doc, view, n),
    );
  }

  /**
   * Состояние шага на виду: ждущий человека, чья сверка не сошлась, —
   * неудачный (для прогона он всё ещё ждёт).
   */
  static state(run: LiveRun, n: number): LiveStepState {
    const state = run.state(n);
    return state === 'waiting' && run.checked() ? 'failed' : state;
  }

  /**
   * Действие текущего шага `n` — за человеком: шаг `manual` начат и не
   * показан неудачным (ждущий, и после перезагрузки вкладки).
   */
  static awaited(run: LiveRun, n: number): boolean {
    return (
      run.manual(n) !== undefined &&
      run.acted() &&
      LiveSteps.state(run, n) !== 'failed'
    );
  }

  private static item(
    doc: Document,
    view: LiveStepsView,
    n: number,
  ): HTMLElement {
    const { run } = view;
    const record = run.record(n);
    const state: LiveStepState =
      n === 0 ? (record?.status ?? 'current') : LiveSteps.state(run, n);
    const card: LiveCard =
      run.running && run.ready && n === run.current() ? 'running' : state;
    const step = view.steps[n - 1];
    const open = LiveSteps.open(view, n, state);
    const item = LiveParts.el(doc, 'li', '');
    item.dataset.step = String(n);
    item.dataset.state = card;
    item.dataset.open = String(open);
    item.title = LiveSteps.SIGNS[card].word;
    item.style.cssText = LiveSteps.frame(card, open);

    const lead =
      open &&
      (card === 'current' ||
        card === 'paused' ||
        card === 'waiting' ||
        card === 'running');
    const line = LiveParts.el(
      doc,
      'div',
      'dmg-live-line',
      '',
      'display:flex;gap:5px',
    );
    const sign = LiveParts.el(
      doc,
      'span',
      'dmg-live-sign',
      LiveSteps.SIGNS[card].sign,
      `flex:none;width:11px;text-align:center;font-weight:600${card === 'done' ? ';color:#1b7a3a' : card === 'failed' ? ';color:#b3261e' : ''}${lead ? ';display:none' : ''}`,
    );
    const full = run.label(n);
    const label = LiveParts.el(
      doc,
      'span',
      'dmg-live-label',
      `${n}. ${step === undefined ? full : LiveWords.short(step, full)}`,
      `flex:1;min-width:0;overflow-wrap:anywhere${open && card !== 'done' && card !== 'accepted' ? ';font-weight:600' : ''}`,
    );
    label.title = full;
    line.append(sign, label);
    if (n > 0 && n === view.pin) LiveSteps.pin(doc, view.writing, item, line);
    if (open && step !== undefined) {
      if (card === 'running') {
        item.append(
          LiveParts.el(
            doc,
            'div',
            'dmg-live-now',
            'Идёт сейчас:',
            'color:#1a66c9;font-weight:600',
          ),
        );
      } else if (run.ready && n === run.current()) {
        item.append(LiveSteps.pointer(doc, view, step, state));
      }
    }
    item.append(line);
    if (open && step !== undefined) {
      item.append(LiveSteps.more(doc, view, step, card, record));
    } else if (open && record?.error !== undefined) {
      item.append(
        LiveSteps.text(doc, 'dmg-live-detail', record.error, '#b3261e'),
      );
    }
    return item;
  }

  /**
   * Раскрыты: идущий или следующий, неудачный и последний пройденный — пока
   * следующий впереди, не идёт и не упал; пройденные — и по клику.
   */
  private static open(
    view: LiveStepsView,
    n: number,
    state: LiveStepState,
  ): boolean {
    const { run, opened } = view;
    if (n === 0) return state === 'failed';
    const current = run.current();
    if (n === current) return true;
    if (state !== 'done' && state !== 'accepted') return false;
    const last = n === (current ?? run.total + 1) - 1;
    const quiet =
      current === undefined ||
      (!run.running && LiveSteps.state(run, current) !== 'failed');
    return opened.get(n) ?? (last && quiet);
  }

  private static frame(card: LiveCard, open: boolean): string {
    if (card === 'pending' || !open) {
      return `padding:1px 4px;border-left:3px solid transparent${card === 'pending' ? ';color:#666' : ''}`;
    }
    const [bar, back] = LiveSteps.CARDS[card];
    return `padding:5px 6px 6px;margin:4px 0;border-radius:4px;border-left:3px solid ${bar};background:${back}`;
  }

  private static pin(
    doc: Document,
    writing: boolean,
    item: HTMLElement,
    line: HTMLElement,
  ): void {
    const pin = writing
      ? LiveParts.el(
          doc,
          'div',
          'dmg-live-pin',
          '✎ замечание запишется сюда',
          'width:fit-content;margin-bottom:3px;background:#ffe9b8;color:#8a5a00;border-radius:4px;padding:0 5px;font-size:12px;line-height:18px',
        )
      : LiveParts.el(
          doc,
          'span',
          'dmg-live-pin',
          '✎',
          'flex:none;color:#8a5a00',
        );
    pin.title = 'Замечание запишется к этому шагу';
    (writing ? item : line).append(pin);
  }

  /** Что сделает «Дальше»; клавиша — пока Ctrl+Enter ведёт сюда. */
  private static pointer(
    doc: Document,
    view: LiveStepsView,
    step: ChatStep,
    state: LiveStepState,
  ): HTMLElement {
    const n = view.run.current() as number;
    const words = LiveSteps.awaited(view.run, n)
      ? 'сверит, когда сделаешь вручную'
      : view.run.acted()
        ? 'только сверит экран'
        : step.manual !== undefined
          ? 'сначала нажми, потом делай вручную:'
          : state === 'failed'
            ? 'сделает этот шаг заново:'
            : 'сделает этот шаг:';
    const line = LiveParts.el(
      doc,
      'div',
      'dmg-live-pointer',
      '',
      'display:flex;gap:6px;align-items:baseline;margin-bottom:3px',
    );
    line.append(
      LiveParts.el(
        doc,
        'span',
        'dmg-live-go',
        view.writing ? 'Дальше' : 'Дальше · Ctrl+Enter',
        'flex:none;background:#1a66c9;color:#fff;border-radius:4px;padding:0 6px;font-size:12px;line-height:18px',
      ),
      LiveParts.el(doc, 'span', '', words),
    );
    return line;
  }

  /** Тело карточки. */
  private static more(
    doc: Document,
    view: LiveStepsView,
    step: ChatStep,
    card: LiveCard,
    record: LiveStepRecord | undefined,
  ): HTMLElement {
    const { run } = view;
    const body = LiveParts.el(doc, 'div', 'dmg-live-more');
    const person = (key: string) => run.person(key);
    const passed = card === 'done';
    const failed = card === 'failed';
    const past = passed || failed || card === 'accepted';
    if (passed) {
      const path = LiveWords.pathPassed(step, record);
      if (path !== undefined) {
        body.append(LiveSteps.text(doc, 'dmg-live-word', path, '#59636d'));
      }
    } else if (step.path !== undefined) {
      const hops =
        card === 'running'
          ? LiveSteps.moving(run)
          : LiveSteps.walked(card, record);
      body.append(LiveSteps.trail(doc, step.path, hops));
    }
    if (failed && record !== undefined) {
      // Начатый ручной: инструкция нужна и после несошедшейся сверки.
      if (step.manual !== undefined && run.acted()) {
        const words = LiveWords.byHand(step.manual);
        body.append(LiveSteps.text(doc, 'dmg-live-manual', words, '#222'));
      }
      const doubt = LiveWords.suspicion(step, record);
      if (doubt !== undefined) {
        body.append(LiveSteps.text(doc, 'dmg-live-doubt', doubt, '#8a5a00'));
      }
      const lines = LiveWords.failure(record);
      const why = lines.length - (record.screen === '' ? 0 : 1);
      for (const [at, line] of lines.entries()) {
        body.append(
          at < why
            ? LiveSteps.text(doc, 'dmg-live-detail', line, '#b3261e')
            : LiveSteps.text(doc, 'dmg-live-came', line, '#59636d'),
        );
      }
    }
    body.append(
      LiveSteps.expectations(
        doc,
        LiveWords.expectations(step, past ? record : undefined, person),
      ),
    );
    if (passed && record !== undefined) {
      const came = LiveWords.came(record);
      if (came !== undefined) {
        body.append(LiveSteps.text(doc, 'dmg-live-came', came, '#59636d'));
      }
    }
    return body;
  }

  private static text(
    doc: Document,
    className: string,
    text: string,
    color: string,
  ): HTMLElement {
    return LiveParts.el(
      doc,
      'div',
      className,
      text,
      `color:${color};margin-top:3px;overflow-wrap:anywhere`,
    );
  }

  /** Ход идущего пути по `progress`. */
  private static moving(run: LiveRun): LiveHops {
    const progress = run.progress();
    if (progress === undefined || progress.phase === 'persona') {
      return { pressed: 0 };
    }
    return progress.phase === 'act'
      ? { pressed: progress.done, at: 'now' }
      : { pressed: progress.done };
  }

  /** Ход по записи: у следующего шага его нет. */
  private static walked(
    card: LiveCard,
    record: LiveStepRecord | undefined,
  ): LiveHops {
    const trace =
      card === 'failed' || card === 'accepted' ? record?.trace : undefined;
    if (trace === undefined) return { pressed: 0 };
    if (card === 'accepted') return { pressed: trace.done };
    return {
      pressed: trace.done,
      at: 'bad',
      ...(trace.stalled ? { doubt: trace.done - 1 } : {}),
    };
  }

  private static trail(
    doc: Document,
    path: readonly string[],
    hops: LiveHops,
  ): HTMLElement {
    const box = LiveParts.el(
      doc,
      'div',
      'dmg-live-path',
      '',
      'display:flex;flex-wrap:wrap;gap:4px;margin:5px 0',
    );
    for (const [at, action] of path.entries()) {
      const mark: LiveHop =
        at < hops.pressed
          ? at === hops.doubt
            ? 'doubt'
            : 'done'
          : at === hops.pressed
            ? (hops.at ?? 'ahead')
            : 'ahead';
      const [sign, word, colors] = LiveSteps.HOPS[mark];
      const hop = LiveParts.el(
        doc,
        'span',
        'dmg-live-hop',
        `${sign}${action}`,
        `border:1px solid;border-radius:9px;padding:0 7px;font-size:12px;line-height:17px;${colors}`,
      );
      hop.title = word;
      hop.dataset.mark = mark;
      box.append(hop);
    }
    return box;
  }

  private static expectations(
    doc: Document,
    { heading, lines }: LiveExpectations,
  ): HTMLElement {
    const box = LiveParts.el(
      doc,
      'div',
      'dmg-live-expect',
      '',
      'margin-top:3px',
    );
    box.append(
      LiveParts.el(
        doc,
        'div',
        'dmg-live-word',
        heading,
        lines.length === 0 ? '' : 'color:#59636d',
      ),
    );
    const signs = {
      ok: ['✓', '#1b7a3a'],
      bad: ['✗', '#b3261e'],
      wait: ['○', '#59636d'],
    } as const;
    for (const { mark, text } of lines) {
      const [sign, color] = signs[mark];
      const row = LiveParts.el(
        doc,
        'div',
        'dmg-live-check',
        '',
        'display:flex;gap:5px',
      );
      row.dataset.mark = mark;
      row.append(
        LiveParts.el(
          doc,
          'span',
          'dmg-live-sign',
          sign,
          `flex:none;width:11px;text-align:center;font-weight:600;color:${color}`,
        ),
        LiveParts.el(doc, 'span', '', text, 'overflow-wrap:anywhere'),
      );
      box.append(row);
    }
    return box;
  }
}
