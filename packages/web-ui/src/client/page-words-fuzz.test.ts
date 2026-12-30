import { expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok, type SerializedResult } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import { TaskEvents } from 'dmg-core/testing/example';
import { type ActionOutcome, FORM_TEXTS } from 'dmg-ui';
import {
  ExamplePagesUiAppDef,
  exampleCodes,
  examplePagesRoutes,
  LIST_ID,
  TASK_A,
  TASK_B,
} from 'dmg-ui/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { ManualPageClock } from '../../testing';
import { regionPlace } from '../module/region-place';
import type {
  ClientMessage as ClientMsg,
  ServerMessage as ServerMsg,
} from '../wire/page-messages.types';
import type { ClientEnd } from '../wire/page-wire.types';
import { PageClient } from './page-client';
import { PAGE_NOTES, RENEW_WAIT_MS } from './page-client.const';

// Перебор событий области: случайные последовательности через `PageClient` с
// подставным концом, ответы — отдельными событиями. Проверяется не текст, а
// обещания слов (D-UI-248). Прогон детерминирован; упавшая последовательность
// сокращается до короткой. `WORDS_FUZZ_RUNS`, `WORDS_FUZZ_SEED` — длинный прогон:
// `WORDS_FUZZ_RUNS=40000 bun test page-words-fuzz`.

const SUBJECT = testUuid(1);
const AT = Date.UTC(2026, 0, 1);
const task = (uuid: string, title: string) => ({
  uuid,
  createdAt: AT,
  updatedAt: AT,
  version: 1,
  ownerId: SUBJECT,
  title,
  status: 'open' as const,
});
const TASKS = [task(TASK_A, 'Хлеб'), task(TASK_B, 'Молоко')];
const CONTEXT = {
  locale: 'ru-RU',
  timeZone: 'Asia/Oral',
  delegate: false,
  readOnly: false,
  subject: { uuid: SUBJECT, roles: [] },
};

const conflict = (reason: 'input' | 'executed' | 'in_progress') =>
  CoreErrors.REQUEST_CONFLICT.make({ requestId: 'draft-1', reason });
const fail = (error: Parameters<typeof ErrorDef.serialize>[0]) =>
  err(ErrorDef.serialize(error)) as SerializedResult;
const ANSWERS = {
  denied: fail(
    CoreErrors.ACCESS_DENIED.make({
      rule: 'canManageAll',
      denyMessage: 'Выполнять задачи может только владелец.',
    }),
  ),
  silent: fail(CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' })),
  version: fail(
    CoreErrors.VERSION_CONFLICT.make({ aggregate: 'task', uuid: TASK_A }),
  ),
  input: fail(conflict('input')),
  running: fail(conflict('in_progress')),
  executed: fail(conflict('executed')),
  guest: fail(CoreErrors.UNAUTHORIZED.make({ callerKind: 'guest' })),
};
type Answer = keyof typeof ANSWERS | 'ok';

const sentencesOf = (note: string): string[] =>
  note.split(/(?<=[.!?…])\s+/).filter((s) => s !== '');

/** Предложения слов самой страницы и формы: отказом приложения не бывают. */
const OWN = new Set(
  [...Object.values(PAGE_NOTES), ...Object.values(FORM_TEXTS)].flatMap(
    (text) => (typeof text === 'string' ? sentencesOf(text) : []),
  ),
);

/** Имена дел перед сказанным о них: ««Выполнить — Хлеб», «…».». */
const LABEL = /^«[^»]*»(, «[^»]*»)*\.$/;

/** Имя дела нажатия по его ключу учёта. */
const DEEDS: Readonly<Record<string, string>> = {
  'create Яйца': 'Создать задачу',
  'create Сыр': 'Создать задачу',
  'complete 0': '✅ Выполнить — Хлеб',
  'complete 1': '✅ Выполнить — Молоко',
  all: 'Выполнить выбранные',
};

/**
 * Что сказано, для поиска повтора: предложения вместе с именами дел перед ними,
 * «Не выполнено» — и с отказом сразу за ним: о разных делах это разное.
 */
const claims = (sentences: readonly string[]): string[] => {
  const said: string[] = [];
  let label: string | undefined;
  let undone = false;
  for (const sentence of sentences) {
    if (LABEL.test(sentence)) {
      label = sentence;
      undone = false;
      continue;
    }
    const bare = sentence.replace(/\.$/, '');
    // Цена: одно нажатие, сказанное в обеих формах, перебор не заметит.
    if (undone && !OWN.has(sentence)) {
      said[said.length - 1] += ` ${bare}`;
      undone = false;
    } else {
      said.push(label === undefined ? bare : `${label} ${bare}`);
      undone = label !== undefined && bare === 'Не выполнено';
    }
  }
  return said;
};

/** Конец провода: каждый вызов ждёт события `reply`. */
class HeldEnd implements ClientEnd {
  readonly calls: {
    readonly id: string;
    readonly uc: string;
    /** Нажатие, чей это вызов, — ключ учёта сказанного. */
    readonly key: string;
    /** Шаг, на котором вызов ушёл. */
    readonly from: number;
  }[] = [];
  readonly watches = new Map<string, string>();
  sent = 0;
  broken = false;
  private readonly handlers: ((m: ServerMsg) => Promise<void> | void)[] = [];
  private readonly breaks: ((error: Error) => void)[] = [];

  constructor(
    private readonly now: () => number,
    readonly context: ClientEnd['context'] = CONTEXT,
  ) {}

  onMessage(handler: (m: ServerMsg) => Promise<void> | void): void {
    this.handlers.push(handler);
  }

  onBreak(handler: (error: Error) => void): void {
    this.breaks.push(handler);
  }

  send(message: ClientMsg): void {
    if (this.broken) return;
    if (message.kind === 'watch') {
      this.watches.set(message.watch, message.address.screen);
    }
    if (message.kind === 'unwatch') this.watches.delete(message.watch);
    if (message.kind !== 'call') return;
    this.sent += 1;
    const { uc, input } = message.call;
    const { title, taskId } = input as { title?: string; taskId?: string };
    const key =
      uc === 'createTask'
        ? `create ${title}`
        : uc === 'completeTask'
          ? `complete ${taskId === TASK_A ? 0 : 1}`
          : 'all';
    this.calls.push({ id: message.id, uc, key, from: this.now() });
  }

  close(): void {
    if (this.broken) return;
    this.broken = true;
    for (const handler of this.breaks) handler(new Error('обрыв'));
  }

  emit(message: ServerMsg): void {
    for (const handler of this.handlers) void handler(message);
  }

  reply(index: number, answer: Answer): void {
    const [call] = this.calls.splice(index, 1);
    if (call === undefined) return;
    const good =
      call.uc === 'listTasks'
        ? ok(TASKS)
        : ok(call.uc === 'createTask' ? { taskId: TASK_A } : {});
    this.emit({
      kind: 'result',
      id: call.id,
      result: answer === 'ok' ? good : ANSWERS[answer],
    });
  }
}

type Step =
  | { readonly do: 'create' | 'complete'; readonly of: 0 | 1 }
  | { readonly do: 'toggle'; readonly of: 0 | 1 }
  | { readonly do: 'reply'; readonly at: number; readonly answer: Answer }
  /** Ответ на ждущее чтение списка, где бы оно ни стояло в очереди. */
  | { readonly do: 'read'; readonly answer: Answer }
  | {
      readonly do:
        | 'ask'
        /** Отметить и спросить: без отметки вопроса не бывает. */
        | 'mark-ask'
        | 'yes'
        | 'no'
        | 'check'
        | 'signal'
        | 'retry'
        | 'drop'
        | 'attach'
        /** Новое соединение: вход кончился. */
        | 'guest'
        /** Код экрана перестаёт приезжать и снова приезжает. */
        | 'code'
        | 'rights'
        | 'expire'
        /** Срок ближайшего повтора чтения вышел; «Обновить». */
        | 'tick'
        | 'update'
        | 'route';
    };

/** Слова о том, что действие могло записаться. */
const DOUBT =
  /могла? записаться|Записалось ли|Более раннее нажатие|ещё выполняется|Проверить не удалось|Экран обновлён\./;
const DENIED = 'Выполнять задачи может только владелец';
const UNSAVED =
  /Не записано: данные изменились|свежие значения|Данные изменились/;
const CREATED = 'Задача создана';
const UNFINISHED =
  /могла? записаться|Записалось ли|Более раннее нажатие|ещё выполняется|Не выполнено/;
/** Отказы, о которых человек должен узнать. */
const TOLD: readonly string[] = [
  CoreErrors.ACCESS_DENIED.code,
  CoreErrors.SERVICE_UNAVAILABLE.code,
  CoreErrors.VERSION_CONFLICT.code,
];
const PATIENT = /Связь прервалась|когда вернётся связь/;

/** Сказанное человеку: что должно оставаться видно и пока что. */
type Said = {
  readonly what: 'denied' | 'doubt' | 'version';
  readonly key: string;
  readonly at: number;
  readonly from: string;
  /** Когда человек видел это последний раз. */
  shown?: number;
};

const flush = async () => {
  for (let turn = 0; turn < 120; turn += 1) await Promise.resolve();
};

/** Нарушенное обещание или `undefined`. */
const play = async (
  steps: readonly Step[],
  stats?: { longest: string; most: number },
): Promise<string | undefined> => {
  let time = 0;
  const now = () => time;
  let end = new HeldEnd(now);
  const clock = new ManualPageClock();
  const codes = exampleCodes({}, ExamplePagesUiAppDef);
  const load = codes.screen.bind(codes);
  let codeless = false;
  codes.screen = (def) =>
    codeless ? Promise.reject(new Error('код не приехал')) : load(def);
  const client = new PageClient({
    app: ExamplePagesUiAppDef,
    codes,
    routes: examplePagesRoutes,
    end,
    observer: new MemoryUiObserver(),
    clock,
    reviveSubject: (raw) => ({
      uuid: (raw as { uuid: string }).uuid,
      hasRole: () => false,
    }),
  });
  let epoch = 0;
  let events = 0;
  let said: Said[] = [];
  /** Начало последнего жеста и последней удачной проверки. */
  let gesture = -1;
  let checkedFrom = -1;
  let checkedAt = -1;
  let checking = -1;
  let retrying = false;
  /** Уходит; нажатие, чей исход увёл; исходы, пришедшие после ухода. */
  let leaving = false;
  let left = Number.POSITIVE_INFINITY;
  let orphans: { readonly key: string; readonly at: number }[] = [];
  let opened = false;
  /** Открывают тот же адрес: сомнения о нём остаются. */
  let sameAddress = false;
  /** Когда ответили «ключ занят». */
  const takenAt = new Map<string, number>();
  /** Когда исход того же нажатия последний раз закрывал сомнение. */
  const closedAt = new Map<string, number>();
  /**
   * Когда ушло чтение с последним отказом приложения; то же — чтения, чей отказ
   * встал вместо экрана.
   */
  let deniedFrom = -1;
  let refusedFrom = -1;
  /** Когда последний раз видели «не записано». */
  let unsaved = -1;
  /** Повтор нажатия получает тот же исход: считается один раз, за первым. */
  const seen = new WeakSet<ActionOutcome>();
  /** Исход не увёл с экрана, хотя после нажатия ничего не начато. */
  let stuck: string | undefined;
  /** «Отмена» ответила одно, а вопрос — другое. */
  let ignored = false;
  const settled: { run: () => void }[] = [];
  const main = () => client.region('main');

  const track = (key: string, promise: Promise<ActionOutcome>) => {
    const from = { time, epoch };
    promise.then(
      (outcome) => {
        if (seen.has(outcome)) return;
        seen.add(outcome);
        settled.push({ run: () => arrive(key, from, outcome) });
      },
      // Бросает только переход удавшегося действия, чей код не приехал.
      () => {
        said = said.filter((s) => s.what !== 'doubt' || s.key !== key);
      },
    );
  };
  const arrive = (
    key: string,
    from: { time: number; epoch: number },
    outcome: ActionOutcome,
  ) => {
    if (leaving && (outcome.kind === 'moved' || outcome.kind === 'exited')) {
      leaving = false;
      left = from.time;
      return;
    }
    if (from.epoch !== epoch) {
      // Удавшийся повтор сомнение о деле закрывает и после ухода.
      const made =
        outcome.kind === 'stayed' ||
        outcome.kind === 'moved' ||
        outcome.kind === 'exited' ||
        (outcome.kind === 'refused' &&
          (outcome.refusal as { reason?: string }).reason === 'executed');
      if (made) said = said.filter((s) => s.what !== 'doubt' || s.key !== key);
      if (outcome.kind === 'refused' && TOLD.includes(outcome.refusal.code)) {
        orphans.push({ key: `${key}: ${outcome.refusal.code}`, at: from.time });
      }
      return;
    }
    const add = (what: Said['what'], name: string = what) => {
      said.push({ what, key, at: time, from: name });
    };
    const close = () => {
      said = said.filter((s) => s.what !== 'doubt' || s.key !== key);
    };
    /** Дело сделано: сомнение о нём не нужно, в том числе ещё не отданное. */
    const resolve = () => {
      closedAt.set(key, time);
      close();
    };
    switch (outcome.kind) {
      case 'stayed':
        resolve();
        return;
      case 'moved':
      case 'exited':
        // Поздний переход (D-UI-239): после нажатия начато новое — экран на
        // месте, и всё сказанное о нём остаётся в силе.
        if (main().status !== 'loading') {
          if (gesture <= from.time) stuck = key;
          resolve();
          return;
        }
        epoch += 1;
        left = from.time;
        said = [];
        return;
      case 'refused': {
        const { code, reason } = outcome.refusal as {
          code: string;
          reason?: string;
        };
        const taken = reason === 'input' ? takenAt.get(key) : undefined;
        if (reason === 'input') takenAt.delete(key);
        if (code === CoreErrors.ACCESS_DENIED.code) add('denied');
        else if (code === CoreErrors.VERSION_CONFLICT.code) {
          // Исход отдан после перечитывания: слова могли показать и раньше.
          if (unsaved <= from.time) add('version');
        } else if (reason === 'executed') resolve();
        // Слова о занятом ключе сказаны ответом, а исход отдан после чтения:
        // их уже могли закрыть исход того же нажатия или отказ чтения,
        // начатого после них. Начатое раньше чтение закрывать не вправе
        // (DEBT-UI-100).
        else if (
          taken !== undefined &&
          (refusedFrom >= taken || (closedAt.get(key) ?? -1) > taken)
        ) {
          close();
        } else {
          close();
          add('doubt', reason ?? code);
        }
        return;
      }
      default:
        return;
    }
  };

  const verify = (where: string): string | undefined => {
    const state = main();
    const note = state.note ?? '';
    if (stuck !== undefined) return `${where}: переход не исполнен (${stuck})`;
    if (ignored) return `${where}: «Отмена» и вопрос расходятся`;
    const orphan = orphans.find((each) => each.at > left);
    if (orphan !== undefined) {
      return `${where}: увело прежнее действие, исход следующего пропал (${orphan.key})`;
    }
    const offline = client.session().get().link === 'offline';
    const reading = state.refreshing || state.status === 'loading';
    if (note.includes(PAGE_NOTES.checked)) {
      if (checking > checkedFrom) {
        checkedFrom = checking;
        checkedAt = time;
      }
    }
    if (stats && note.length > stats.longest.length) stats.longest = note;
    const sentences = sentencesOf(note);
    if (stats && sentences.length > stats.most) stats.most = sentences.length;
    const spoken = claims(sentences);
    if (new Set(spoken).size !== spoken.length) {
      return `${where}: повтор в заметке «${note}»`;
    }
    // Об одном деле — либо «более раннее нажатие», либо сомнение о нём самом.
    const twice = Object.values(DEEDS).find(
      (deed) =>
        note.includes(`«${deed}». ${PAGE_NOTES.earlierPress}`) &&
        note.includes(`«${deed}». ${PAGE_NOTES.unconfirmed}`),
    );
    if (twice !== undefined) {
      return `${where}: о деле и более раннее, и нет «${note}»`;
    }
    if (state.check && offline) return `${where}: check без связи`;
    // Экрана нет — проверять нечего: есть «Повторить».
    if (state.check && state.status === 'empty')
      return `${where}: check без экрана`;
    if (state.check && !DOUBT.test(note)) {
      return `${where}: check без слов о сомнении «${note}»`;
    }
    if (
      !offline &&
      state.stale !== 'offline' &&
      DOUBT.test(note) &&
      !state.check
    ) {
      return `${where}: сомнение без check «${note}»`;
    }
    if (
      state.catchUp &&
      (state.check ||
        offline ||
        !note.startsWith(PAGE_NOTES.behind) ||
        note.includes(PAGE_NOTES.stale))
    ) {
      return `${where}: «Обновить» не к месту «${note}»`;
    }
    if (note.includes(FORM_TEXTS.conflict) && state.status === 'refused') {
      return `${where}: «свежие подставлены» на непрочитанном экране`;
    }
    // Отказ приложения вместо экрана — ответ: сомнение закрыто.
    if (state.status === 'refused' && !state.failed) {
      refusedFrom = deniedFrom;
      said = said.filter((s) => s.what !== 'doubt');
    }
    // Открылся другой экран: сказанное о прежнем ушло с ним.
    // Загрузка после «Повторить» — тот же экран, пока действие не увело.
    if (state.status !== 'loading') retrying = false;
    const another =
      state.status === 'loading' && (!retrying || note.includes(CREATED));
    if (another) {
      if (!opened) {
        epoch += 1;
        leaving = true;
        left = Number.POSITIVE_INFINITY;
        orphans = [];
      }
      // Тот же адрес сомнения не закрывает: читается — оно в строке, встал — в области.
      said = sameAddress ? said.filter((s) => s.what === 'doubt') : [];
    }
    if (state.status !== 'loading') sameAddress = false;
    opened = another;
    said = said.filter((s) =>
      s.what === 'doubt'
        ? !(s.at < checkedFrom && gesture > checkedAt)
        : !((s.shown ?? time) < gesture),
    );
    if (UNSAVED.test(note)) unsaved = time;
    // Несделанное и непроверенное не лежит там, где место слов не рисует.
    // Чтение адреса при связи — исключение: оно кончится экраном или отказом.
    const place = regionPlace('main', state, {
      link: client.session().get().link,
      guest: end.context.subject === undefined,
      left: false,
    });
    const hidden =
      place.kind === 'waiting' ||
      place.kind === 'failed' ||
      place.kind === 'signIn' ||
      (place.kind === 'loading' && state.status !== 'loading');
    if (hidden && note.includes('«') && UNFINISHED.test(note)) {
      return `${where}: слова там, где их не видно (${place.kind}) «${note}»`;
    }
    // Чего не показывает область, то показывают строки.
    const rows = client.leftActs().get();
    const told = [note, ...rows.map((act) => `«${act.action}». ${act.text}`)]
      .join(' ')
      .trim();
    for (const s of said) {
      const seen =
        s.what === 'denied'
          ? told.includes(DENIED)
          : s.what === 'version'
            ? UNSAVED.test(told) || reading
            : DOUBT.test(told) || PATIENT.test(told);
      if (s.what === 'version' ? UNSAVED.test(told) : seen) s.shown = time;
      if (!seen) {
        return `${where}: пропало (${s.what}, ${s.from}, ${s.key}); видно «${told}», ${state.status}`;
      }
      // Ни одно непроверенное дело из заметки не пропадает.
      if (s.what === 'doubt' && !told.includes(`«${DEEDS[s.key]}`)) {
        return `${where}: непроверенное дело не названо (${s.key}); видно «${told}»`;
      }
    }
    return undefined;
  };

  const turn = async (where: string): Promise<string | undefined> => {
    await flush();
    for (const each of settled.splice(0)) each.run();
    return verify(where);
  };

  const press = (step: Step): void => {
    const revision = main().view?.revision ?? 0;
    const quiet = () => undefined;
    switch (step.do) {
      case 'create': {
        gesture = time;
        const title = step.of === 0 ? 'Яйца' : 'Сыр';
        track(`create ${title}`, client.submit('main', 'create', { title }));
        return;
      }
      case 'complete': {
        gesture = time;
        const taskId = step.of === 0 ? TASK_A : TASK_B;
        track(
          `complete ${step.of}`,
          client.submitInput('main', 'complete', { taskId }, revision),
        );
        return;
      }
      case 'mark-ask': {
        const state = main().view?.state as
          | { selected?: readonly string[] }
          | undefined;
        if (!state?.selected?.length) {
          void client.local('main', 'toggle', { taskId: TASK_A });
        }
        gesture = time;
        track('all', client.submit('main', 'completeSelected', {}));
        return;
      }
      case 'ask':
        gesture = time;
        track('all', client.submit('main', 'completeSelected', {}));
        return;
      case 'yes':
        if (main().confirm === undefined) return;
        gesture = time;
        track('all', client.confirm('main'));
        return;
      // Жестом для слов не считается: отмена не снимает ничего, кроме вопроса.
      case 'no': {
        if (main().confirm === undefined) return;
        const gone = client.decline('main');
        ignored ||= gone !== (main().confirm === undefined);
        return;
      }
      case 'toggle': {
        gesture = time;
        const taskId = step.of === 0 ? TASK_A : TASK_B;
        void client.local('main', 'toggle', { taskId });
        return;
      }
      case 'check':
        if (!main().check || main().refreshing) return;
        gesture = time;
        checking = time;
        void client.check('main').catch(quiet);
        return;
      case 'signal': {
        const [watch] = [...end.watches].findLast(
          ([, screen]) => screen === LIST_ID,
        ) ?? [undefined];
        if (watch === undefined || end.broken) return;
        events += 1;
        const eventId = `e-${events}`;
        end.emit({
          kind: 'signal',
          watch,
          signal: {
            event: TaskEvents.created.name,
            eventId,
            trace: {
              cause: { kind: 'event', eventId },
              correlationId: eventId,
            },
          },
        });
        return;
      }
      case 'retry':
        if (!main().failed) return;
        // Экран тот же: исход действия, начатого до повтора, ждут по-прежнему.
        retrying = true;
        void client.retry('main').catch(quiet);
        return;
      case 'drop':
        end.close();
        return;
      case 'attach':
        if (!end.broken) return;
        end = new HeldEnd(now);
        void client.attach(end);
        return;
      case 'guest': {
        if (!end.broken) return;
        const { subject: _, ...guest } = CONTEXT;
        end = new HeldEnd(now, guest);
        void client.attach(end);
        return;
      }
      case 'code':
        codeless = !codeless;
        return;
      case 'rights':
        if (!end.broken) end.emit({ kind: 'context', context: CONTEXT });
        return;
      case 'expire':
        clock.advance(RENEW_WAIT_MS);
        return;
      case 'tick':
        clock.advance(clock.pending()[0] ?? 0);
        return;
      case 'update':
        if (!main().catchUp || main().refreshing) return;
        gesture = time;
        void client.check('main').catch(quiet);
        return;
      case 'route':
        epoch += 1;
        opened = true;
        leaving = false;
        orphans = [];
        left = Number.POSITIVE_INFINITY;
        // Уход и есть новый жест: проверенное с ним уходит.
        gesture = time;
        sameAddress = true;
        said = said.filter((s) => s.what === 'doubt');
        void client.route('/').catch(quiet);
        return;
      case 'read': {
        const at = end.calls.findIndex((each) => each.uc === 'listTasks');
        if (at >= 0) press({ do: 'reply', at, answer: step.answer });
        return;
      }
      case 'reply': {
        const call = end.calls[step.at % Math.max(1, end.calls.length)];
        if (call === undefined) return;
        const read = call.uc === 'listTasks';
        const odd = !['ok', 'silent', 'denied'].includes(step.answer);
        if (step.answer === 'input' && !read) takenAt.set(call.key, time);
        if (step.answer === 'denied' && read) deniedFrom = call.from;
        const answer = read && odd ? 'ok' : step.answer;
        end.reply(
          end.calls.indexOf(call),
          read && end.context.subject === undefined ? 'guest' : answer,
        );
      }
    }
  };

  void client.route('/');
  await flush();
  end.reply(0, 'ok');
  await flush();

  for (const [index, step] of steps.entries()) {
    time += 1;
    press(step);
    const wrong = await turn(`${index + 1} ${step.do}`);
    if (wrong !== undefined) return wrong;
  }

  // Концовка: связь есть, на всё ответили — что осталось, снимается по просьбе.
  const finish = async (where: string): Promise<string | undefined> => {
    for (let round = 0; round < 60; round += 1) {
      time += 1;
      codeless = false;
      if (end.context.subject === undefined) end.close();
      if (end.broken) press({ do: 'attach' });
      else if (end.calls.length > 0) end.reply(0, 'ok');
      else return undefined;
      const wrong = await turn(where);
      if (wrong !== undefined) return wrong;
    }
    return `${where}: чтения не кончаются`;
  };
  const wrong = await finish('концовка');
  if (wrong !== undefined) return wrong;
  if (main().refreshing) return 'концовка: refreshing не снят';
  if (!main().check) return undefined;
  const before = end.sent;
  time += 1;
  press({ do: 'check' });
  await flush();
  if (end.sent === before) {
    return `концовка: «Проверить» ничего не делает, ${main().status}, вопрос ${main().confirm !== undefined}`;
  }
  const checked = await finish('проверка');
  if (checked !== undefined) return checked;
  if (!main().note?.includes(PAGE_NOTES.checked)) {
    return `концовка: проверено, а сказано «${main().note}»`;
  }
  time += 1;
  press({ do: 'toggle', of: 0 });
  const chosen = await turn('выбор');
  if (chosen !== undefined) return chosen;
  return main().check || main().note !== undefined
    ? `концовка: проверено и отмечено, а осталось «${main().note}»`
    : undefined;
};

/** Повторяемый генератор: mulberry32. */
const random = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
  };
};

const sequence = (seed: number): Step[] => {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[next(items.length)] as T;
  const half = () => next(2) as 0 | 1;
  const answers: Answer[] = [
    'ok',
    'ok',
    'silent',
    'silent',
    'denied',
    'version',
    'input',
    'running',
    'executed',
  ];
  /** Сигнал, и чтение молчит, пока не кончатся повторы. */
  const mute: readonly Step[] = [
    { do: 'signal' },
    { do: 'reply', at: 0, answer: 'silent' },
    ...[1, 2, 3].flatMap((): Step[] => [
      { do: 'tick' },
      { do: 'reply', at: 0, answer: 'silent' },
    ]),
  ];
  /** Чтение не ответило, «Повторить», обрыв: экран прочитать нечем. */
  const unread: readonly Step[] = [
    { do: 'route' },
    { do: 'read', answer: 'silent' },
    { do: 'retry' },
    { do: 'drop' },
  ];
  const one = (): Step => {
    const dice = next(100);
    if (dice < 40) return { do: 'reply', at: next(4), answer: pick(answers) };
    if (dice < 50) return { do: 'create', of: half() };
    if (dice < 62) return { do: 'complete', of: half() };
    if (dice < 70) return { do: 'toggle', of: half() };
    return {
      do: pick([
        'ask',
        'mark-ask',
        'yes',
        'no',
        'check',
        'check',
        'signal',
        'retry',
        'drop',
        'attach',
        'attach',
        'guest',
        'code',
        'rights',
        'expire',
        'tick',
        'tick',
        'update',
        'route',
      ] as const),
    };
  };
  return Array.from({ length: 2 + next(11) }, () =>
    next(20) === 0 ? (next(2) === 0 ? mute : unread) : [one()],
  ).flat();
};

/** Короче, пока нарушение того же рода остаётся. */
const shrink = async (steps: readonly Step[], wrong: string) => {
  const kind = (text?: string) => text?.replace(/^[^:]*: /, '').slice(0, 24);
  let short = [...steps];
  for (let index = 0; index < short.length; ) {
    const less = short.filter((_, i) => i !== index);
    if (kind(await play(less)) === kind(wrong)) {
      short = less;
      index = 0;
    } else index += 1;
  }
  return short;
};
const show = (steps: readonly Step[]) =>
  steps
    .map((s) =>
      s.do === 'reply'
        ? `reply[${s.at}]=${s.answer}`
        : 'of' in s
          ? `${s.do}(${s.of})`
          : s.do,
    )
    .join(' → ');

test('случайные последовательности событий не нарушают обещаний слов', async () => {
  const runs = Number(process.env.WORDS_FUZZ_RUNS ?? 300);
  const first = Number(process.env.WORDS_FUZZ_SEED ?? 1);
  const found = new Map<string, { count: number; example: string }>();
  const stats = { longest: '', most: 0 };
  for (let seed = first; seed < first + runs; seed += 1) {
    const steps = sequence(seed);
    const wrong = await play(steps, stats);
    if (wrong === undefined) continue;
    const kind = wrong.replace(/^[^:]*: /, '').slice(0, 60);
    const known = found.get(kind);
    if (known !== undefined) {
      known.count += 1;
      continue;
    }
    const short = await shrink(steps, wrong);
    found.set(kind, {
      count: 1,
      example: `${show(short)}\n    ${await play(short)} (зерно ${seed})`,
    });
  }
  if (process.env.WORDS_FUZZ_RUNS) {
    console.log(stats.most, stats.longest);
    for (const [kind, { count, example }] of found) {
      console.log(`${count} × ${kind}\n    ${example}`);
    }
  }
  expect([...found.values()].map((f) => f.example)).toEqual([]);
}, 600_000);
