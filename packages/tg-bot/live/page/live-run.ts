import type {
  ChatCase,
  ChatStep,
  ChatText,
} from '../../testing/case/chat-case.types';
import { ChatStepLabel } from '../../testing/case/chat-step-label';
import { LivePersons } from './live-persons';
import type {
  LiveCame,
  LiveChat,
  LiveCheck,
  LiveCheckKind,
  LiveConfig,
  LiveHooks,
  LiveMessage,
  LiveMode,
  LiveNote,
  LivePlace,
  LiveProgress,
  LiveReport,
  LiveSpot,
  LiveStepRecord,
  LiveStepState,
  LiveStore,
  LiveTexts,
  LiveTime,
  LiveTrace,
} from './live-run.types';
import { LiveText } from './live-text';

/** Ожидание ответа бота, правки и кнопок, мс (урок четвёртого прогона школы). */
const WAIT_MS = 4000;
/** Ожидание `until` — фрагмент придёт не сразу (D-UI-210: на панели — ждать появления), мс. */
const UNTIL_MS = 30_000;
/** Шаг опроса чата, мс. */
const POLL_MS = 200;

/** Что видно у сообщения: тело и клавиатура строкой — по ним видна перемена. */
type Seen = { readonly text: string; readonly keyboard: string };

/** Сообщение бота глазами сверки: адресат, тело без пометки, кнопки. */
type Incoming = LiveMessage & {
  readonly to: string | undefined;
  readonly body: string;
};

/**
 * Шаг, у которого начато действие: снимок «до» шага (по нему ожидания), снимок
 * и всплывающий ответ перед последним действием (по ним ответ на него),
 * сделано ли действие, ждёт ли человека, не сошлась ли сверка (`missed`);
 * `path` — пройденная часть недошедшего пути.
 */
type Pending = {
  readonly n: number;
  readonly before: ReadonlyMap<string, Seen>;
  readonly last: ReadonlyMap<string, Seen>;
  readonly toast: string;
  readonly acted: boolean;
  readonly waiting: boolean;
  readonly missed?: boolean;
  readonly path?: LiveTrace;
};

/** Что хранится во вкладке: ни id сообщений, ни словаря персон; `acted` — шаг, чьё действие уже сделано, `path` — недошедший путь этого шага. */
type Saved = {
  readonly at: number;
  readonly acted?: number;
  readonly path?: LiveTrace;
  readonly steps: readonly LiveStepRecord[];
  readonly notes: readonly LiveNote[];
};

/** Чем был экран на действии пути. */
type LiveScreen = Pick<LiveSpot, 'screen' | 'buttons'>;

/** Открыт не чат прогона: сбой чата, а не действия. */
class ChatAway extends Error {
  readonly reason = 'Открыт другой чат.';
}

/** Не сошлось у шага: к тексту — что пришло в чат; иной бросок (чат, разметка) — текстом как есть. */
class StepFailure extends Error {
  /** `reason` — короткая причина человеку; у неудачи сверки её нет. */
  constructor(
    message: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

const list = (value: ChatText | undefined): readonly string[] =>
  value === undefined ? [] : typeof value === 'string' ? [value] : value;

const labels = (m: LiveMessage): string[] => m.rows.flat().map((b) => b.label);

const pressable = (m: LiveMessage, label?: string): boolean =>
  m.rows
    .flat()
    .some(
      (b) => !b.link && (label === undefined || LiveText.same(b.label, label)),
    );

const seen = (m: Incoming): Seen => ({
  text: m.body,
  keyboard: JSON.stringify(m.rows),
});

const inline = (m: Incoming): string =>
  [
    `«${m.body}»`,
    ...m.rows.map((row) =>
      row.map((b) => `[${b.label}${b.link ? ' ↗' : ''}]`).join(' '),
    ),
  ].join(' ');

/**
 * Исполнитель кейса панели живого прогона (D-UI-214) без DOM: шаг 0 —
 * «бот отвечает» (персоны — из ответа `/persona`), шаг — смена персоны,
 * действие, сверка по сообщениям, пришедшим или исправленным после шага,
 * закрытие по ответу бота на последнее действие, до 4 с. `path` проходится
 * целиком или по действию с паузой после каждого; сверка — после последнего.
 * Наружу — `report()` и хуки.
 * @see packages/tg-bot/live/page/live-run.test.ts
 */
export class LiveRun {
  readonly on: LiveHooks = { step: () => {}, note: () => {}, finish: () => {} };
  private readonly chatCase: ChatCase;
  private readonly texts: LiveTexts;
  private readonly key: string;
  private readonly records = new Map<number, LiveStepRecord>();
  private notes: LiveNote[] = [];
  private at = 0;
  private persons: ReadonlyMap<string, string> | undefined;
  private persona: string | undefined;
  private pending: Pending | undefined;
  /** Ход идущего шага. */
  private course: LiveProgress | undefined;
  /** Живое место не сменилось, когда нажатие идущего шага не вышло. */
  private stalled = false;
  /** Шаг с выполненным действием из записи вкладки: после шага 0 — без повтора действия. */
  private restored: number | undefined;
  /** Недошедший путь шага `restored`. */
  private restoredPath: LiveTrace | undefined;
  /** Чат прогона — заголовок на шаге 0. */
  private room: string | undefined;
  private busy = false;
  private stopped = false;
  /** Экраны пройденных действий пути (`шаг:действие`) — для замечаний; только в памяти. */
  private readonly left = new Map<string, LiveScreen>();

  constructor(
    config: LiveConfig,
    private readonly ports: {
      readonly chat: LiveChat;
      readonly time: LiveTime;
      readonly store: LiveStore;
      /** Уведомление о ходе шага: после смены персоны, действия, в начале сверки. */
      readonly progress?: () => void;
    },
  ) {
    this.chatCase = config.case;
    this.texts = config.texts;
    this.key = `dmg-ui/live:${config.case.title}#${config.case.version}`;
    this.load();
  }

  get total(): number {
    return this.chatCase.steps.length;
  }

  /** Шаг 0 прошёл в этом встраивании. */
  get ready(): boolean {
    return this.persons !== undefined;
  }

  /** Идёт шаг. */
  get running(): boolean {
    return this.busy;
  }

  /** Ход идущего шага; шаг не идёт — `undefined`. */
  progress(): LiveProgress | undefined {
    return this.course;
  }

  /** Имя персоны из ответа `/persona`; до шага 0 — `undefined`. */
  person(key: string): string | undefined {
    return this.persons?.get(key);
  }

  /**
   * Действие текущего шага сделано целиком (или сорвалось): «Дальше» только
   * сверит, повтор — `repeat()`. На паузе пути — `false`.
   */
  acted(): boolean {
    return this.done() && this.pending?.path === undefined;
  }

  /** Пройденная часть пути текущего шага, пока шаг не идёт: пауза; до шага 0 — из записи вкладки. */
  paused(): LiveTrace | undefined {
    return this.busy ? undefined : this.unfinished();
  }

  /** Впереди больше одного действия пути: «Весь шаг» есть что пройти. */
  rest(): boolean {
    const step = this.chatCase.steps[this.at];
    if (step?.path === undefined || step.manual !== undefined) return false;
    return !this.acted() && step.path.length - (this.paused()?.done ?? 0) > 1;
  }

  /** «Повторить действие» доступно: действие сделано или путь на паузе. */
  canRepeat(): boolean {
    return this.canNext() && (this.acted() || this.paused() !== undefined);
  }

  /** Сверка текущего шага не сошлась после начала этого ожидания. */
  checked(): boolean {
    return this.pending?.n === this.at + 1 && this.pending.missed === true;
  }

  /** Прогон снят (панель снята или встроена заново): чат не трогает, вкладку не пишет, хуки молчат. */
  stop(): void {
    this.stopped = true;
  }

  /** Номер текущего шага (с единицы); кейс пройден — `undefined`. */
  current(): number | undefined {
    return this.at < this.total ? this.at + 1 : undefined;
  }

  /** «Дальше» доступно: шаг 0 прошёл, шаг не идёт, прогон не снят, кейс не пройден. */
  canNext(): boolean {
    return this.ready && !this.busy && !this.stopped && this.at < this.total;
  }

  /**
   * «Засчитать» доступно: как «Дальше», и шаг начат — действие сделано, шаг
   * ждёт человека (`manual`) или сверка уже не сошлась. Неначатый шаг не
   * засчитывается: его действие пропало бы, а отметка не отменяется. Путь на
   * паузе не засчитывается: остаток пропал бы.
   */
  canAccept(): boolean {
    const n = this.at + 1;
    return (
      this.canNext() &&
      this.paused() === undefined &&
      (this.pending?.n === n || this.records.get(n)?.status === 'failed')
    );
  }

  /** Что видно на месте шага `n`. */
  state(n: number): LiveStepState {
    const record = this.records.get(n);
    if (n === this.at + 1) {
      if (this.pending?.waiting) return 'waiting';
      if (record?.status === 'failed') return 'failed';
      return this.paused() === undefined ? 'current' : 'paused';
    }
    return record?.status ?? 'pending';
  }

  /** Запись шага `n` в этом прогоне. */
  record(n: number): LiveStepRecord | undefined {
    return this.records.get(n);
  }

  /**
   * Подпись шага `n` (0 — «бот отвечает») в форме стенограммы мира: «Анна
   * пишет «/start»», «Часы +1d». У шага с записью — подпись записи (что
   * было сделано, и после перезагрузки); до шага 0 имён нет — ключ персоны.
   */
  label(n: number): string {
    if (n === 0) return `бот отвечает: ${this.texts.persona}`;
    const recorded = this.records.get(n)?.label;
    if (recorded !== undefined) return recorded;
    const step = this.chatCase.steps[n - 1];
    if (step === undefined) return `шаг ${n}`;
    return ChatStepLabel.of(step, this.name(step.who) ?? '');
  }

  /** Инструкция человеку у шага `manual`. */
  manual(n: number): string | undefined {
    return this.chatCase.steps[n - 1]?.manual;
  }

  /** Шаг 0: `/persona` — список персон dev-бота; каждый ключ кейса в нём. */
  async ping(): Promise<LiveStepRecord> {
    return this.exclusive(async () => {
      this.persons = undefined;
      this.persona = undefined;
      let error: string | undefined;
      let screen = '';
      try {
        const reply = await this.reply(
          this.texts.persona,
          (m) => LivePersons.parse(m.body, this.texts) !== undefined,
        );
        screen = reply.found?.body ?? '';
        const { persona } = this.texts;
        error = !reply.fresh
          ? `после «${persona}» в ленте ничего нового — панель читает не ту ленту или сообщение не ушло: ${this.ports.chat.feed}`
          : !reply.own
            ? `разметка сообщений web Telegram сменилась — своего «${persona}» в ленте нет: ${this.ports.chat.markup}`
            : reply.found === undefined
              ? `бот не ответил на ${persona} за 4 с — бот запущен без dev-режима?`
              : this.meet(reply.found.body);
        if (error === undefined) this.resume();
      } catch (failure) {
        error = LiveRun.message(failure);
      }
      const record: LiveStepRecord = {
        n: 0,
        label: this.label(0),
        status: error === undefined ? 'done' : 'failed',
        ...(error === undefined ? {} : { error }),
        screen,
        buttons: [],
      };
      this.records.set(0, record);
      this.emit('step', record);
      return record;
    });
  }

  /** Персоны из ответа `/persona`: каждый ключ кейса есть — словарь принят, нет — текст неудачи. */
  private meet(reply: string): string | undefined {
    const found = LivePersons.parse(reply, this.texts) ?? new Map();
    const keys = new Set(
      this.chatCase.steps
        .flatMap((s) => [s.who, s.to])
        .filter((k) => k !== undefined),
    );
    const missing = [...keys].filter((k) => !found.has(k));
    if (missing.length > 0)
      return `персон нет в dev-боте: ${missing.join(', ')}`;
    this.persons = found;
    return undefined;
  }

  /** После шага 0: чат прогона запомнен; шаг с действием из записи вкладки — ждёт сверки, не повтора. */
  private resume(): void {
    this.room = this.ports.chat.title();
    if (this.restored !== this.at + 1) return;
    this.restored = undefined;
    const path = this.restoredPath;
    this.restoredPath = undefined;
    // Путь: ждать смены места не от чего — нажатие идёт сразу.
    this.pending = {
      ...this.start(this.at + 1),
      acted: true,
      ...(path === undefined ? {} : { path, last: new Map() }),
    };
  }

  /**
   * «Дальше»: текущий шаг — действие и сверка; повтор после неудачи с
   * выполненным действием — только сверка; `manual` — сначала ждёт человека
   * (`undefined`), затем сверка. `path` в режиме `one` — одно действие и пауза
   * (`undefined`), недошедший путь продолжается с того же места.
   */
  async next(mode: LiveMode = 'all'): Promise<LiveStepRecord | undefined> {
    if (!this.canNext()) return undefined;
    return this.exclusive(async () => {
      const n = this.at + 1;
      const step = this.chatCase.steps[this.at] as ChatStep;
      const target = this.name(step.to ?? step.who);
      let pending = this.pending?.n === n ? this.pending : undefined;
      let failure: { text: string; broken: boolean } | undefined;
      let toast = '';
      let reason: string | undefined;
      let checks: LiveCheck[] = [];
      let came: LiveCame | undefined;
      let answered = false;
      const resume = pending?.path;
      // Без действия в этот заход ход пути — из прежней записи шага.
      const kept = pending?.acted ? this.records.get(n)?.trace : undefined;
      let trace = resume ?? kept;
      let acting = false;
      this.stalled = false;
      try {
        const away = this.away();
        if (away !== undefined) throw away;
        if (pending === undefined || !pending.acted || resume !== undefined) {
          let from = 0;
          if (pending !== undefined && resume !== undefined) {
            // Продолжение пути: снимок «до» прежний, ход — с того же места.
            from = resume.done;
            this.course = { phase: 'act', done: from };
            if (step.who !== undefined) await this.become(step.who, from);
            this.course = { phase: 'act', done: from };
          } else {
            if (step.manual !== undefined) {
              this.pending = { ...this.start(n), acted: true, waiting: true };
              this.save();
              return undefined;
            }
            if (step.who !== undefined) await this.become(step.who);
            this.course = { phase: 'act', done: 0 };
            this.pending = this.start(n);
          }
          acting = true;
          if (await this.act(step, mode, from)) {
            this.course = undefined;
            this.records.delete(n);
            this.save();
            return undefined;
          }
          pending = { ...(this.pending as Pending), acted: true };
          this.pending = pending;
          this.save();
        }
        const { before, last, toast: stale } = pending;
        this.notify('check', this.course?.done ?? kept?.done ?? 0);
        const start = this.ports.time.now();
        let failures: string[] = [];
        await this.until(
          () => {
            const shown = this.ports.chat.toast();
            // Последний отличный: ответ промежуточного нажатия мог прийти
            // позже его экрана; найденный фрагмент шага не перезаписывается.
            // Пустой не совпадает и с фрагментом из одних эмодзи.
            const found =
              toast !== '' &&
              step.toast !== undefined &&
              LiveText.has(toast, step.toast);
            if (!found && shown !== '' && shown !== stale) toast = shown;
            const outcome = this.check(step, before, last, target, toast);
            failures = outcome.failures;
            checks = outcome.checks;
            came = outcome.came;
            answered = outcome.answered;
            const late = this.ports.time.now() - start >= WAIT_MS;
            return outcome.settled || (late && failures.length === 0);
          },
          list(step.until).length > 0 ? UNTIL_MS : WAIT_MS,
        );
        if (failures.length > 0) throw new StepFailure(failures.join('; '));
      } catch (error) {
        // Снимок шага мог смениться по ходу действия.
        pending = this.pending?.n === n ? this.pending : pending;
        failure = {
          text: LiveRun.message(error),
          broken: !(error instanceof StepFailure),
        };
        if (error instanceof StepFailure || error instanceof ChatAway) {
          reason ??= error.reason;
        }
        if (!(error instanceof StepFailure)) {
          checks = [];
          came = undefined;
        }
      }
      if (acting && step.path !== undefined) {
        const done = this.course?.done ?? 0;
        trace = this.stalled ? { done, stalled: true } : { done };
      }
      this.course = undefined;
      const after = this.safely(() =>
        this.changed(pending?.before ?? new Map(), target),
      ) ?? { texts: [], keyboards: [] };
      const shown =
        after.texts.at(-1) ??
        after.keyboards.at(-1) ??
        this.safely(() => this.last(target));
      const record: LiveStepRecord = {
        n,
        label: this.label(n),
        ...(step.who === undefined ? {} : { who: step.who }),
        status: failure === undefined ? 'done' : 'failed',
        ...(failure === undefined
          ? {}
          : {
              error:
                target === undefined || failure.broken
                  ? failure.text
                  : `${failure.text}. Пришло в чат ${target}: ${LiveRun.arrived(after)}`,
            }),
        screen: shown?.body ?? '',
        buttons: shown === undefined ? [] : labels(shown),
        ...(toast === '' ? {} : { toast }),
        ...(failure === undefined &&
        !answered &&
        toast === '' &&
        step.clock === undefined
          ? { silent: true as const }
          : {}),
        ...LiveRun.details({ checks, came, trace, reason }),
      };
      if (failure === undefined) {
        this.pending = undefined;
        this.at += 1;
      } else if (this.pending !== undefined) {
        this.pending = { ...this.pending, missed: true };
      }
      this.records.set(n, record);
      this.save();
      this.emit('step', record);
      this.finish();
      return record;
    });
  }

  /** «Повторить действие»: действие текущего шага (путь — с начала) — заново, затем сверка. */
  async repeat(mode: LiveMode = 'all'): Promise<LiveStepRecord | undefined> {
    if (!this.canRepeat()) return undefined;
    // В чужом чате место в пути не стирается: `next` запишет неудачу.
    if (this.safely(() => this.away() === undefined)) {
      this.leave();
      this.pending = undefined;
      this.save();
    }
    return this.next(mode);
  }

  /** Начало шага `n`: снимок «до» — сообщения и всплывающий ответ. */
  private start(n: number): Pending {
    const before = this.snapshot();
    return {
      n,
      before,
      last: before,
      toast: this.ports.chat.toast(),
      acted: false,
      waiting: false,
    };
  }

  /** «Засчитать»: текущий шаг верен на экране, хоть сверка и спорит. */
  accept(): LiveStepRecord | undefined {
    if (!this.canAccept()) return undefined;
    const n = this.at + 1;
    const old = this.records.get(n);
    const step = this.chatCase.steps[this.at] as ChatStep;
    const shown = this.safely(() => this.last(this.name(step.to ?? step.who)));
    const record: LiveStepRecord = {
      n,
      label: this.label(n),
      ...(step.who === undefined ? {} : { who: step.who }),
      status: 'accepted',
      ...(old?.error === undefined ? {} : { error: old.error }),
      screen: old?.screen ?? shown?.body ?? '',
      buttons: old?.buttons ?? (shown === undefined ? [] : labels(shown)),
      ...LiveRun.details(old ?? {}),
    };
    this.records.set(n, record);
    this.pending = undefined;
    this.at += 1;
    this.save();
    this.emit('step', record);
    this.finish();
    return record;
  }

  /** Место замечания к шагу `step` сейчас: шаг и, на недошедшем пути, действие. */
  mark(step: number): LivePlace {
    const path = step === this.at + 1 ? this.unfinished() : undefined;
    return path === undefined ? { step } : { step, done: path.done };
  }

  /**
   * Замечание без слов человека к шагу или взятому раньше месту (по умолчанию —
   * к текущему начатому или последнему пройденному шагу): экран и кнопки — из
   * записи шага, иначе последнее сообщение персоны. На недошедшем пути — экран
   * действия: пока оно последнее — живой, потом — запомненный перед следующим.
   */
  spot(at?: number | LivePlace): LiveSpot {
    const taken =
      typeof at === 'object' ? at : this.mark(at ?? this.noteStep());
    const n = taken.step;
    // Место без действия (шаг без пути, путь не начат) — как номер шага.
    const { done } = taken.done === undefined ? this.mark(n) : taken;
    const chatStep = this.chatCase.steps[n - 1];
    const who = chatStep?.who ?? this.persona;
    const current = done !== undefined && this.mark(n).done === done;
    const record = done === undefined ? this.records.get(n) : undefined;
    const shown =
      done !== undefined
        ? current
          ? undefined
          : this.left.get(`${n}:${done}`)
        : record;
    const read =
      shown ??
      this.screen(
        this.safely(() =>
          current ? this.live(this.name(who)) : this.last(this.name(who)),
        ),
      );
    const after = done === undefined ? undefined : chatStep?.path?.[done - 1];
    return {
      step: n,
      label: this.label(n),
      ...(who === undefined ? {} : { who }),
      ...(after === undefined ? {} : { after }),
      screen: read.screen,
      buttons: read.buttons,
    };
  }

  /**
   * Замечание человека к шагу или месту `at`. Пустое — `undefined`.
   */
  note(comment: string, at?: number | LivePlace): LiveNote | undefined {
    const text = comment.trim();
    if (text === '') return undefined;
    const note: LiveNote = { ...this.spot(at), comment: text };
    this.notes.push(note);
    this.save();
    this.emit('note', note);
    return note;
  }

  /**
   * Отпечаток паузы — живой экран и «экран не сменился»: по нему панель видит
   * поздний ответ бота и нажатие человека. Ответ пришёл — пометка снята. Не на
   * паузе — `undefined`.
   */
  peek(): string | undefined {
    const n = this.at + 1;
    const path = this.paused();
    if (path === undefined) return undefined;
    const who = this.name(this.chatCase.steps[this.at]?.who);
    const pending = this.pending;
    if (path.stalled && pending?.n === n) {
      // После перезагрузки снимка действия нет — новое считается от встраивания.
      const since = pending.last.size === 0 ? pending.before : pending.last;
      if (this.safely(() => this.answered(since, who))) {
        this.pending = { ...pending, path: { done: path.done } };
        this.save();
      }
    }
    const { screen, buttons } = this.spot(n);
    return JSON.stringify([screen, buttons, this.paused()]);
  }

  /** Шаг замечания по умолчанию. */
  noteStep(): number {
    return this.pending !== undefined ||
      this.unfinished() !== undefined ||
      this.records.get(this.at + 1) !== undefined
      ? this.at + 1
      : Math.max(this.at, 1);
  }

  /** Итог: шаги этого прогона и прошлых встраиваний, замечания — копии. */
  report(): LiveReport {
    return structuredClone({
      title: this.chatCase.title,
      version: this.chatCase.version,
      ready: this.ready,
      done: this.at,
      total: this.total,
      steps: [...this.records.values()].sort((a, b) => a.n - b.n),
      notes: this.notes,
    });
  }

  private async exclusive<T>(run: () => Promise<T>): Promise<T> {
    this.busy = true;
    try {
      return await run();
    } finally {
      this.busy = false;
    }
  }

  /** Действие текущего шага начато: сделано, ждёт человека или путь на полдороге. */
  private done(): boolean {
    return this.pending?.n === this.at + 1 && this.pending.acted;
  }

  /** Пройденная часть пути текущего шага, и пока он идёт. */
  private unfinished(): LiveTrace | undefined {
    if (this.pending?.n === this.at + 1) return this.pending.path;
    return this.restored === this.at + 1 ? this.restoredPath : undefined;
  }

  /** Открыт не чат прогона — сбой с его причиной. */
  private away(): ChatAway | undefined {
    const room = this.ports.chat.title();
    return room === this.room
      ? undefined
      : new ChatAway(
          `открыт чат «${room}», а прогон — в чате «${this.room}»: вернись в него, действие не выполнено`,
        );
  }

  /** Перед следующим действием пути экран текущего запоминается. */
  private leave(): void {
    const n = this.at + 1;
    const done = this.unfinished()?.done;
    if (done === undefined) return;
    const who = this.name(this.chatCase.steps[this.at]?.who);
    this.left.set(
      `${n}:${done}`,
      this.screen(this.safely(() => this.live(who))),
    );
  }

  private screen(shown: LiveMessage | undefined): LiveScreen {
    return shown === undefined
      ? { screen: '', buttons: [] }
      : { screen: this.addressed(shown).body, buttons: labels(shown) };
  }

  /** Экран шага на паузе: что сменилось у `name` с начала шага, иначе его последнее сообщение. */
  private live(name: string | undefined): Incoming | undefined {
    const { texts, keyboards } = this.changed(
      this.pending?.before ?? this.snapshot(),
      name,
    );
    return texts.at(-1) ?? keyboards.at(-1) ?? this.last(name);
  }

  /** Смена персоны `/persona <ключ>`: ответ dev-бота до 4 с; `done` — сделано действий пути. */
  private async become(key: string, done = 0): Promise<void> {
    if (this.persona === key) return;
    const expected = LiveText.fill(this.texts.switched, {
      name: this.name(key) ?? key,
      key,
    });
    this.course = { phase: 'persona', done };
    const reply = await this.reply(`${this.texts.persona} ${key}`, (m) =>
      m.body.includes(expected),
    );
    if (reply.found === undefined) {
      throw new StepFailure(
        `бот не переключил персону «${key}» за 4 с`,
        'Бот не переключил персону.',
      );
    }
    this.persona = key;
    this.notify('act', done);
  }

  /** Действие шага; нажатие ждёт кнопку до 4 с. Путь встал на паузу — `true`. */
  private async act(
    step: ChatStep,
    mode: LiveMode,
    from: number,
  ): Promise<boolean> {
    const mark = () => {
      this.pending = { ...(this.pending as Pending), acted: true };
    };
    if (step.clock !== undefined) {
      const { found: reply } = await this.reply(
        `${this.texts.clock} ${step.clock}`,
        () => true,
      );
      mark();
      const first = reply?.body.split('\n')[0] ?? '';
      if (reply === undefined) {
        throw new StepFailure(
          `бот не ответил на ${this.texts.clock} за 4 с`,
          `Бот не ответил на ${this.texts.clock}.`,
        );
      }
      if (!first.startsWith(this.texts.clockStatus)) {
        throw new StepFailure(
          `часы не сдвинуты: «${first}»`,
          'Часы не сдвинуты.',
        );
      }
      if (reply.body.includes(this.texts.clockFailed)) {
        throw new StepFailure(
          'колбэк сдвига продукта не удался',
          'Колбэк сдвига продукта не удался.',
        );
      }
      this.advance();
      return false;
    }
    const who = step.who as string;
    if (step.say !== undefined) {
      await this.send(step.say);
      this.advance();
    } else if (step.press !== undefined) {
      await this.press(who, step.press);
      this.advance();
    } else if (step.pressIn !== undefined) {
      const [text, label] = step.pressIn;
      const name = this.name(who);
      const pressed = await this.until(() => {
        const found = this.incoming().findLast(
          (m) =>
            m.to === name && LiveText.has(m.body, text) && pressable(m, label),
        );
        return found !== undefined && this.tap(found.id, label);
      });
      if (!pressed) {
        throw new StepFailure(
          `нет сообщения с «${text}» и кнопкой «${label}» у ${name}`,
          `Сообщения с «${text}» и кнопкой «${label}» на экране нет.`,
        );
      }
      this.advance();
    } else if (step.path !== undefined) {
      return this.walk(step, step.path, mode, from);
    }
    return false;
  }

  /**
   * Действия пути с `from`; пройденная часть пишется во вкладку после каждого,
   * кроме последнего, — перезагрузка не нажмёт дважды. В режиме `one` после
   * действия не последнего — пауза: ответ на него ждётся до 4 с.
   */
  private async walk(
    step: ChatStep,
    path: readonly string[],
    mode: LiveMode,
    from: number,
  ): Promise<boolean> {
    const who = step.who as string;
    let after = (this.pending as Pending).last;
    for (let at = from; at < path.length; at += 1) {
      const action = path[at] as string;
      if (at === 0) await this.send(action);
      else {
        try {
          await this.press(who, action, { after, toast: step.toast });
        } catch (error) {
          // Чужой чат — сбой чата, а не нажатия: путь цел.
          const away = this.safely(() => this.away());
          if (away !== undefined) {
            this.stalled = false;
            throw away;
          }
          // Нажатие не вышло: путь не продолжить — сверка или повтор с начала.
          this.leave();
          this.pending = { ...(this.pending as Pending), path: undefined };
          throw error;
        }
      }
      const done = at + 1;
      const last = done === path.length;
      this.pending = {
        ...(this.pending as Pending),
        acted: true,
        path: last ? undefined : { done },
      };
      if (!last) this.save();
      this.advance();
      after = this.pending.last;
      if (mode === 'one' && !last) {
        await this.settle(who, done);
        return true;
      }
    }
    return false;
  }

  /** Ждёт ответ на действие перед паузой; не дождался — `stalled`. */
  private async settle(who: string, done: number): Promise<void> {
    this.notify('check', done);
    const { last } = this.pending as Pending;
    const name = this.name(who);
    if (await this.until(() => this.answered(last, name))) return;
    this.pending = {
      ...(this.pending as Pending),
      path: { done, stalled: true },
    };
  }

  /**
   * Нажатие кнопки живого места персоны — последнего её сообщения с нажимаемой
   * кнопкой. Нажатие `path` ждёт, пока место сменится против `after` (снимок
   * перед предыдущим действием) и погаснет всплывающий ответ с фрагментом
   * `toast` шага — тот же текст следующего от него не отличить. Смену ждёт до
   * 4 с, погасание — до 4 с от смены (не сменилось — от конца первого срока);
   * дальше жмёт, что есть.
   */
  private async press(
    who: string,
    label: string,
    path?: {
      readonly after: ReadonlyMap<string, Seen>;
      readonly toast: string | undefined;
    },
  ): Promise<void> {
    const name = this.name(who);
    const place = () =>
      this.incoming().findLast((m) => m.to === name && pressable(m));
    const stale = (m: Incoming) => {
      const was = path?.after.get(m.id);
      const now = seen(m);
      return was?.text === now.text && was.keyboard === now.keyboard;
    };
    const shown = () => {
      const visible = this.ports.chat.toast();
      return (
        visible !== '' &&
        path?.toast !== undefined &&
        LiveText.has(visible, path.toast)
      );
    };
    const start = this.ports.time.now();
    /** Когда место сменилось (или вышел срок смены), мс от начала. */
    let moved: number | undefined;
    const pressed = await this.until(
      () => {
        const found = place();
        if (found === undefined) return false;
        const passed = this.ports.time.now() - start;
        if (passed < WAIT_MS && stale(found)) return false;
        moved ??= Math.min(passed, WAIT_MS);
        if (passed - moved < WAIT_MS && shown()) return false;
        return this.tap(found.id, label);
      },
      path?.toast === undefined ? WAIT_MS : 2 * WAIT_MS,
    );
    if (!pressed) {
      const found = this.safely(place);
      this.stalled = found !== undefined && stale(found);
      throw new StepFailure(
        `нет кнопки «${label}» в живом месте ${name}; есть: ${found === undefined ? 'ничего' : labels(found).join(', ')}`,
        `Кнопки «${label}» на экране нет.`,
      );
    }
  }

  /**
   * Нажатие в сообщении `id`; снимок и всплывающий ответ берутся перед ним и
   * ложатся в шаг только при удачном нажатии.
   */
  private tap(id: string, label: string): boolean {
    const last = this.snapshot();
    const toast = this.ports.chat.toast();
    this.leave();
    if (!this.ports.chat.press(id, label)) return false;
    this.pending = { ...(this.pending as Pending), last, toast };
    return true;
  }

  /**
   * Отправка текста и ответ dev-аккаунту (без пометки) по признаку — до 4 с;
   * `own` — своё сообщение с этим текстом видно в ленте (разметка сообщений цела),
   * `fresh` — в ленте было новое после отправки (панель читает ту ленту).
   */
  private async reply(
    text: string,
    match: (m: Incoming) => boolean,
  ): Promise<{ own: boolean; fresh: boolean; found: Incoming | undefined }> {
    const before = new Set(this.ports.chat.messages().map((m) => m.id));
    await this.send(text);
    let own = false;
    let seen = false;
    let found: Incoming | undefined;
    await this.until(() => {
      const fresh = this.ports.chat.messages().filter((m) => !before.has(m.id));
      seen ||= fresh.length > 0;
      own ||= fresh.some((m) => m.out && m.text === text);
      found = fresh
        .filter((m) => !m.out)
        .map((m) => this.addressed(m))
        .find((m) => m.to === undefined && match(m));
      return found !== undefined;
    });
    return { own, fresh: seen, found };
  }

  /** Отправка в чат — пока прогон не снят. */
  private async send(text: string): Promise<void> {
    if (this.stopped) throw new Error('прогон снят: панель встроена заново');
    await this.ports.chat.send(text);
  }

  /**
   * Сверка шага: тексты — по новым и с изменённым текстом, кнопки — по
   * новым и с изменённой клавиатурой с начала шага (`before`, D-UI-210);
   * `settled` — положительные сошлись и есть ответ на последнее действие (со
   * снимка `last`; у `toast` шага ответа не ждут), а без них — есть ответ
   * (D-UI-218). `came` — на чём сошлось первое из положительных.
   */
  private check(
    step: ChatStep,
    before: ReadonlyMap<string, Seen>,
    last: ReadonlyMap<string, Seen>,
    target: string | undefined,
    toast: string,
  ): {
    failures: string[];
    settled: boolean;
    checks: LiveCheck[];
    came: LiveCame | undefined;
    answered: boolean;
  } {
    const { texts, keyboards } = this.changed(before, target);
    const text = (f: string) => texts.findLast((m) => LiveText.has(m.body, f));
    const button = (l: string) =>
      keyboards.findLast((m) =>
        m.rows.flat().some((b) => LiveText.same(b.label, l)),
      );
    let came: LiveCame | undefined;
    const one = (kind: LiveCheckKind, wanted: string): LiveCheck => {
      const byButton = kind === 'expectBtn' || kind === 'absentBtn';
      const found = byButton ? button(wanted) : text(wanted);
      const absent = kind === 'absent' || kind === 'absentBtn';
      if (!absent && found !== undefined) {
        came ??= { text: found.body, by: byButton ? 'button' : 'text' };
      }
      return { kind, text: wanted, ok: (found === undefined) === absent };
    };
    const each = (
      kind: LiveCheckKind,
      value: ChatText | undefined,
    ): LiveCheck[] => list(value).map((wanted) => one(kind, wanted));
    const expected = each('expect', step.expect);
    const awaited = each('until', step.until);
    const buttons = each('expectBtn', step.expectBtn);
    const popup: LiveCheck[] =
      step.toast === undefined
        ? []
        : [
            {
              kind: 'toast',
              text: step.toast,
              ok: LiveText.has(toast, step.toast),
            },
          ];
    const absent = each('absent', step.absent);
    const absentBtn = each('absentBtn', step.absentBtn);
    if (popup[0]?.ok) came ??= { text: toast, by: 'toast' };
    const checks = [
      ...expected,
      ...awaited,
      ...buttons,
      ...popup,
      ...absent,
      ...absentBtn,
    ];
    // Порядок неудач свой: «нет текста», затем кнопки, ответ на нажатие — в конце.
    const failures = [
      ...expected,
      ...awaited,
      ...absent,
      ...buttons,
      ...absentBtn,
      ...popup,
    ]
      .filter((c) => !c.ok)
      .map(LiveRun.failed);
    const positive =
      expected.length + awaited.length + buttons.length + popup.length > 0;
    const answered = this.answered(last, target);
    const settled = positive
      ? failures.length === 0 && (answered || step.toast !== undefined)
      : answered;
    return { failures, settled, checks, came, answered };
  }

  /** Несошедшееся ожидание — словами `error`. */
  private static failed({ kind, text }: LiveCheck): string {
    const words: Record<LiveCheckKind, string> = {
      expect: `нет «${text}»`,
      until: `не дождались «${text}»`,
      expectBtn: `нет кнопки «${text}»`,
      toast: `ответ на нажатие без «${text}»`,
      absent: `есть «${text}»`,
      absentBtn: `есть кнопка «${text}»`,
    };
    return words[kind];
  }

  /** Поля записи сверх прежних: пустые не пишутся. */
  private static details({
    checks,
    came,
    trace,
    reason,
  }: Partial<LiveStepRecord>): Partial<LiveStepRecord> {
    return {
      ...(checks === undefined || checks.length === 0 ? {} : { checks }),
      ...(came === undefined ? {} : { came }),
      ...(trace === undefined ? {} : { trace }),
      ...(reason === undefined ? {} : { reason }),
    };
  }

  /** Действие удалось. */
  private advance(): void {
    this.notify('act', (this.course?.done ?? 0) + 1);
  }

  /** Новый ход шага — и уведомление панели; снятый прогон молчит. */
  private notify(phase: LiveProgress['phase'], done: number): void {
    this.course = { phase, done };
    if (this.stopped) return;
    try {
      this.ports.progress?.();
    } catch {
      // Сбой панели не роняет шаг.
    }
  }

  /**
   * Ответ на действие: после снимка есть новое или изменённое сообщение, и это
   * не уход экрана — кнопки сняты, а прежний текст цел или дополнен.
   */
  private answered(
    last: ReadonlyMap<string, Seen>,
    target: string | undefined,
  ): boolean {
    const { texts, keyboards } = this.changed(last, target);
    return [...texts, ...keyboards].some((m) => {
      const was = last.get(m.id);
      const left =
        was !== undefined &&
        was.keyboard !== '[]' &&
        m.rows.length === 0 &&
        m.body.startsWith(was.text);
      return !left;
    });
  }

  /** Сообщения чата `target`, у которых после снимка сменились текст или клавиатура. */
  private changed(
    before: ReadonlyMap<string, Seen>,
    target: string | undefined,
  ): { texts: Incoming[]; keyboards: Incoming[] } {
    const mine = this.incoming().filter((m) => m.to === target);
    const moved = (part: keyof Seen) =>
      mine.filter((m) => before.get(m.id)?.[part] !== seen(m)[part]);
    return { texts: moved('text'), keyboards: moved('keyboard') };
  }

  private snapshot(): ReadonlyMap<string, Seen> {
    return new Map(this.incoming().map((m) => [m.id, seen(m)]));
  }

  private incoming(): Incoming[] {
    return this.ports.chat
      .messages()
      .filter((m) => !m.out)
      .map((m) => this.addressed(m));
  }

  private addressed(m: LiveMessage): Incoming {
    return { ...m, ...LiveText.addressed(m.text, this.texts.mark) };
  }

  private last(name: string | undefined): Incoming | undefined {
    return this.incoming().findLast(
      (m) => this.persons === undefined || m.to === name,
    );
  }

  /** Опрос до срока (4 с): условие сошлось — `true`; прогон снят — `false` до следующей пробы: нажатия идут только из пробы. */
  private async until(probe: () => boolean, ms = WAIT_MS): Promise<boolean> {
    const start = this.ports.time.now();
    for (;;) {
      if (this.stopped) return false;
      if (probe()) return true;
      if (this.ports.time.now() - start >= ms) return false;
      await this.ports.time.sleep(POLL_MS);
    }
  }

  private name(key: string | undefined): string | undefined {
    return key === undefined ? undefined : (this.persons?.get(key) ?? key);
  }

  /** Чтение чата для подписи неудачи и замечания: пропавшая разметка — пусто. */
  private safely<T>(read: () => T): T | undefined {
    try {
      return read();
    } catch {
      return undefined;
    }
  }

  /** Кейс пройден — `finish`: шаг доводит `at` до конца один раз за прогон. */
  private finish(): void {
    if (this.at < this.total) return;
    this.emit('finish', this.report());
  }

  private emit<K extends keyof LiveHooks>(
    hook: K,
    value: Parameters<LiveHooks[K]>[0],
  ): void {
    if (this.stopped) return;
    try {
      (this.on[hook] as (v: typeof value) => void)(structuredClone(value));
    } catch {
      // Сбой хука продукта не останавливает прогон: выход наружу — его дело.
    }
  }

  private load(): void {
    try {
      const saved = JSON.parse(
        String(this.ports.store.read(this.key)),
      ) as Saved | null;
      if (typeof saved?.at !== 'number') return;
      const steps = [...saved.steps];
      const notes = [...saved.notes];
      for (const record of steps) this.records.set(record.n, record);
      this.notes = notes;
      this.at = Math.min(Math.max(0, saved.at), this.total);
      this.restored = saved.acted;
      this.restoredPath = this.walked(saved);
    } catch {
      // Испорченная запись — прогон с нуля.
    }
  }

  /** Недошедший путь из записи вкладки; негодный — отброшен. */
  private walked(saved: Saved): LiveTrace | undefined {
    if (saved.acted !== this.at + 1) return undefined;
    const length = this.chatCase.steps[this.at]?.path?.length ?? 0;
    const done = saved.path?.done ?? 0;
    if (!Number.isInteger(done) || done < 1 || done >= length) return undefined;
    return saved.path?.stalled === true ? { done, stalled: true } : { done };
  }

  private save(): void {
    if (this.stopped) return;
    const held = this.done();
    const acted = held ? this.at + 1 : this.restored;
    const path = held ? this.pending?.path : this.restoredPath;
    const saved: Saved = {
      at: this.at,
      ...(acted === undefined ? {} : { acted }),
      ...(path === undefined ? {} : { path }),
      steps: [...this.records.values()].filter((r) => r.n > 0),
      notes: this.notes,
    };
    try {
      this.ports.store.write(this.key, JSON.stringify(saved));
    } catch {
      // Хранилище вкладки полно или закрыто: прогон идёт, перезагрузка его потеряет.
    }
  }

  private static arrived(after: {
    texts: Incoming[];
    keyboards: Incoming[];
  }): string {
    const all = [...new Set([...after.texts, ...after.keyboards])];
    return all.length === 0
      ? 'ничего'
      : all
          .map(
            (m) =>
              `${inline(m)}${after.texts.includes(m) ? '' : m.rows.length === 0 ? ' (кнопки сняты)' : ' (только кнопки)'}`,
          )
          .join(' | ');
  }

  private static message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
