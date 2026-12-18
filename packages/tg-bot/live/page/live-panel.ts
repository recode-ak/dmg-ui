import { LiveFrame, type LiveFrameBox } from './live-frame';
import { KChat, type KPart } from './live-k-chat';
import { type LiveKeyCommand, type LiveKeyPress, LiveKeys } from './live-keys';
import { LiveRun } from './live-run';
import type {
  LiveConfig,
  LiveHooks,
  LiveReport,
  LiveStepState,
  LiveStore,
  LiveTime,
} from './live-run.types';

/** Начало итога встраивания: по нему агент узнаёт ответ панели. */
const PREFIX = 'dmg-ui/tg-bot/live';
const ROOT_ID = 'dmg-live';

/** Знак шага в списке панели и его слово — подсказка у строки шага. */
const MARKS: Readonly<
  Record<LiveStepState, { readonly sign: string; readonly word: string }>
> = {
  done: { sign: '✓', word: '✓ пройден' },
  failed: { sign: '✗', word: '✗ не сошёлся' },
  accepted: { sign: '≈', word: '≈ засчитан вручную' },
  current: { sign: '▶', word: '▶ следующий' },
  waiting: { sign: '…', word: '… ждёт тебя' },
  pending: { sign: '·', word: '· впереди' },
};

/** Что панель оставляет во вкладке: итог и хуки — выход наружу, снятие — для повторного встраивания. */
type LiveHandle = {
  readonly report: () => LiveReport;
  readonly on: LiveHooks;
  readonly unmount: () => void;
};

type Scope = typeof globalThis & { dmgLive?: LiveHandle };

/** Элементы панели, которые перерисовываются. */
type Parts = {
  readonly root: HTMLElement;
  readonly head: HTMLElement;
  readonly title: HTMLElement;
  readonly body: HTMLElement;
  readonly fold: HTMLButtonElement;
  readonly status: HTMLElement;
  readonly actions: HTMLElement;
  readonly ping: HTMLButtonElement;
  readonly next: HTMLButtonElement;
  readonly accept: HTMLButtonElement;
  readonly repeat: HTMLButtonElement;
  readonly steps: HTMLElement;
  readonly noteStep: HTMLSelectElement;
  readonly note: HTMLTextAreaElement;
  readonly save: HTMLButtonElement;
  readonly notes: HTMLElement;
  readonly hint: HTMLElement;
  readonly handle: HTMLElement;
};

/**
 * Панель живого прогона во вкладке web Telegram (D-UI-214): шаг 0 «бот
 * отвечает», «Дальше», «Засчитать», замечание к шагу; горячие клавиши
 * (`LiveKeys`); перетаскивается за шапку, тянется за нижний край, место и
 * высота — во вкладке (`LiveFrame`); клавиши из панели чату не уходят.
 * Наружу — `globalThis.dmgLive`: `report()` и хуки `on`.
 * @see browser/live-panel.browser.test.ts
 */
export class LivePanel {
  /** Место и высота панели; свёрнута — высота не задана. */
  private frame: LiveFrameBox = { left: 0, top: 0, height: 0 };
  /** Где был фокус до Ctrl+Space: туда он возвращается из замечания. */
  private before: HTMLElement | undefined;

  private constructor(
    private readonly doc: Document,
    private readonly run: LiveRun,
    private readonly parts: Parts,
    private readonly broken: readonly KPart[],
    private readonly store: LiveStore,
  ) {}

  /** Встраивание: снимает прежнюю панель, проверяет разметку, отдаёт строку итога. */
  static mount(scope: Scope, config: LiveConfig): string {
    const doc = scope.document as Document | undefined;
    if (doc === undefined) {
      return `${PREFIX}: документа нет — скрипт встраивается во вкладку web Telegram`;
    }
    scope.dmgLive?.unmount();
    const time: LiveTime = {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => scope.setTimeout(resolve, ms)),
    };
    const store: LiveStore = {
      read: (key) => scope.localStorage.getItem(key),
      write: (key, value) => scope.localStorage.setItem(key, value),
    };
    const run = new LiveRun(config, {
      chat: new KChat(doc, time),
      time,
      store,
    });
    const broken = KChat.missing(doc);
    const parts = LivePanel.build(doc);
    const { title, version } = config.case;
    parts.title.textContent = `${title}, версия ${version}`;
    const panel = new LivePanel(doc, run, parts, broken, store);
    const unmount = panel.attach(scope);
    scope.dmgLive = {
      report: () => run.report(),
      on: run.on,
      unmount,
    };
    panel.render();
    return broken.length > 0
      ? `${PREFIX}: разметка web Telegram сменилась — не найдено: ${broken.map(KChat.describe).join(', ')}`
      : `${PREFIX}: «${title}», версия ${version} — шагов ${run.total}, пройдено ${run.report().done}; начни с «Бот отвечает?»`;
  }

  /** Обработчики кнопок, перетаскивания и клавиш; отдаёт снятие панели. */
  private attach(scope: Scope): () => void {
    const { parts } = this;
    const act = (work: () => unknown) => async () => {
      const pending = work();
      this.render();
      await pending;
      this.render();
    };
    parts.ping.addEventListener(
      'click',
      act(() => this.run.ping()),
    );
    parts.next.addEventListener(
      'click',
      act(() => this.run.next()),
    );
    parts.accept.addEventListener(
      'click',
      act(() => this.run.accept()),
    );
    parts.repeat.addEventListener(
      'click',
      act(() => this.run.repeat()),
    );
    parts.save.addEventListener('click', () => {
      this.run.note(parts.note.value, Number(parts.noteStep.value));
      parts.note.value = '';
      this.render();
    });
    parts.fold.addEventListener('click', () => {
      parts.body.hidden = !parts.body.hidden;
      parts.handle.hidden = parts.body.hidden;
      parts.fold.textContent = parts.body.hidden ? 'Развернуть' : 'Свернуть';
      parts.root.dataset.folded = String(parts.body.hidden);
      this.place(scope, false);
    });
    parts.head.addEventListener('pointerdown', (event) => this.drag(event));
    parts.handle.addEventListener('pointerdown', (event) => this.resize(event));
    const commands: Record<LiveKeyCommand, () => unknown> = {
      ping: act(() => this.run.ping()),
      next: act(() => this.run.next()),
      accept: act(() => this.run.accept()),
      repeat: act(() => this.run.repeat()),
      fold: () => parts.fold.click(),
      note: () => this.toNote(),
      back: () => this.back(),
      save: () => {
        parts.save.click();
        this.back();
      },
      leave: () => this.back(),
      notePrev: () => this.shiftNote(-1),
      noteNext: () => this.shiftNote(1),
    };
    // Своё сочетание — действие панели и дальше не идёт; клавиши из панели не
    // всплывают к web Telegram: Esc закрыл бы чат, ввод ушёл бы в его поле.
    const keys = (event: Event) => {
      if (
        event.type === 'keydown' &&
        this.hotkey(event as KeyboardEvent, commands)
      ) {
        return;
      }
      if (event.target instanceof Node && parts.root.contains(event.target)) {
        event.stopImmediatePropagation();
      }
    };
    const kinds = ['keydown', 'keypress', 'keyup'] as const;
    for (const kind of kinds) scope.addEventListener(kind, keys, true);
    const fit = () => this.place(scope, false);
    scope.addEventListener('resize', fit);
    this.doc.body.append(parts.root);
    this.place(scope, false, LiveFrame.parse(this.safeRead()));
    return () => {
      this.run.stop();
      for (const kind of kinds) scope.removeEventListener(kind, keys, true);
      scope.removeEventListener('resize', fit);
      parts.root.remove();
      delete scope.dmgLive;
    };
  }

  /** Сочетание панели: действие или причина недоступности в строке статуса; своё — `true`. */
  private hotkey(
    event: KeyboardEvent,
    commands: Readonly<Record<LiveKeyCommand, () => unknown>>,
  ): boolean {
    const { parts, run } = this;
    const inNote = event.target === parts.note;
    const press: LiveKeyPress = {
      key: event.key,
      code: event.code,
      ctrl: event.ctrlKey,
      meta: event.metaKey,
      shift: event.shiftKey,
      alt: event.altKey,
      repeat: event.repeat,
      inNote,
      noteEmpty: parts.note.value.trim() === '',
    };
    const action = LiveKeys.action(press, {
      broken: this.broken.length > 0,
      ready: run.ready,
      running: run.running,
      canNext: run.canNext(),
      canAccept: run.canAccept(),
      acted: run.acted(),
      done: run.current() === undefined,
    });
    if (action.kind === 'none') return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (action.kind === 'do') commands[action.command]();
    if (action.kind === 'blocked') {
      parts.status.textContent = `Сочетание недоступно: ${action.why}.`;
    }
    return true;
  }

  /** Фокус в замечание к шагу `noteStep()`; откуда пришёл — запомнено. */
  private toNote(): void {
    const { parts } = this;
    const active = this.doc.activeElement;
    this.before =
      active instanceof HTMLElement && !parts.root.contains(active)
        ? active
        : undefined;
    if (parts.body.hidden) parts.fold.click();
    parts.noteStep.value = String(this.run.noteStep());
    parts.note.focus();
  }

  /** Фокус из замечания — туда, где был; текст поля остаётся. */
  private back(): void {
    const target = this.before;
    this.before = undefined;
    if (target?.isConnected) target.focus();
    else this.parts.note.blur();
  }

  /** Шаг замечания на `by` в пределах списка. */
  private shiftNote(by: number): void {
    const select = this.parts.noteStep;
    const at = select.selectedIndex + by;
    if (at >= 0 && at < select.options.length) select.selectedIndex = at;
  }

  /** Сохранённое место — или пусто, если вкладка не даёт прочитать. */
  private safeRead(): string | null {
    try {
      return this.store.read(LiveFrame.KEY);
    } catch {
      return null;
    }
  }

  /** Наименьшая высота: шапка, статус, кнопки, ручка и отступы. */
  private min(): number {
    const { head, status, actions, handle } = this.parts;
    return (
      head.offsetHeight +
      status.offsetHeight +
      actions.offsetHeight +
      handle.offsetHeight +
      20
    );
  }

  /** Место и высота в окне (зажаты); `save` — запомнить во вкладке. */
  private place(
    scope: Scope,
    save: boolean,
    box: Partial<LiveFrameBox> = this.frame,
  ): void {
    const { root, body } = this.parts;
    const view = { width: scope.innerWidth, height: scope.innerHeight };
    this.frame = LiveFrame.resolve(box, view, this.min());
    root.style.left = `${this.frame.left}px`;
    root.style.top = `${this.frame.top}px`;
    root.style.right = 'auto';
    root.style.height = body.hidden ? '' : `${this.frame.height}px`;
    if (!save) return;
    try {
      this.store.write(LiveFrame.KEY, JSON.stringify(this.frame));
    } catch {
      // Вкладка не даёт писать — панель работает без памяти места.
    }
  }

  /** Перетаскивание за шапку: панель — там, где её отпустили; место запомнено. */
  private drag(start: PointerEvent): void {
    if (start.target instanceof HTMLButtonElement) return;
    const { left, top } = this.frame;
    this.follow(start, (event, save) =>
      this.view(save, {
        ...this.frame,
        left: left + event.clientX - start.clientX,
        top: top + event.clientY - start.clientY,
      }),
    );
  }

  /** Тянем нижний край: высота — по вертикали, от наименьшей до края окна; запомнена. */
  private resize(start: PointerEvent): void {
    const { height } = this.frame;
    this.follow(start, (event, save) =>
      this.view(save, {
        ...this.frame,
        height: height + event.clientY - start.clientY,
      }),
    );
  }

  /** Движение указателя до отпускания: `apply` с каждым шагом, в конце — с сохранением. */
  private follow(
    start: PointerEvent,
    apply: (event: PointerEvent, save: boolean) => void,
  ): void {
    const move = (event: PointerEvent) => apply(event, false);
    const stop = (event: PointerEvent) => {
      this.doc.removeEventListener('pointermove', move);
      this.doc.removeEventListener('pointerup', stop);
      apply(event, true);
    };
    this.doc.addEventListener('pointermove', move);
    this.doc.addEventListener('pointerup', stop);
    start.preventDefault();
  }

  /** `place` в окне документа панели. */
  private view(save: boolean, box: LiveFrameBox): void {
    const scope = this.doc.defaultView as Scope | null;
    if (scope !== null) this.place(scope, save, box);
  }

  private render(): void {
    const { parts, run } = this;
    const broken = this.broken.length > 0;
    parts.ping.disabled = broken || run.running;
    parts.next.disabled = broken || !run.canNext();
    parts.accept.disabled = broken || !run.canAccept();
    parts.repeat.disabled = broken || !run.canNext() || !run.acted();
    parts.status.textContent = this.status();
    parts.steps.replaceChildren(
      ...[
        0,
        ...run.report().steps.map((s) => s.n),
        ...LivePanel.range(run.total),
      ]
        .filter((n, i, all) => all.indexOf(n) === i)
        .sort((a, b) => a - b)
        .map((n) => this.step(n)),
    );
    const at = run.noteStep();
    parts.noteStep.replaceChildren(
      ...LivePanel.range(Math.min(Math.max(at, 1), run.total)).map((n) => {
        const option = this.doc.createElement('option');
        option.value = String(n);
        option.textContent = `${n}. ${run.label(n)}`;
        option.selected = n === at;
        return option;
      }),
    );
    parts.notes.replaceChildren(
      ...run.report().notes.map((note) => {
        const item = this.doc.createElement('li');
        item.textContent = `${note.step}. ${note.label}: ${note.comment}`;
        return item;
      }),
    );
  }

  private step(n: number): HTMLElement {
    const { run } = this;
    const state: LiveStepState =
      n === 0 ? (run.record(0)?.status ?? 'current') : run.state(n);
    const item = this.doc.createElement('li');
    item.dataset.step = String(n);
    item.dataset.state = state;
    item.textContent = `${MARKS[state].sign} ${n}. ${run.label(n)}`;
    item.title = MARKS[state].word;
    const record = run.record(n);
    const detail =
      record?.error ??
      (record?.toast === undefined ? undefined : `ответ: «${record.toast}»`);
    if (detail !== undefined) {
      const line = this.doc.createElement('div');
      line.className = 'dmg-live-detail';
      line.textContent = detail;
      item.append(line);
    }
    if (n === run.current()) item.scrollIntoView?.({ block: 'nearest' });
    return item;
  }

  private status(): string {
    const { run } = this;
    if (this.broken.length > 0) {
      return `Панель не находит: ${this.broken.map((part) => part.name).join(', ')}. Открыт ли чат с ботом в web.telegram.org/k/? Открой его кликом в списке и встрой заново; не помогло — скажи агенту.`;
    }
    const n = run.current();
    if (run.running)
      return n === undefined || !run.ready
        ? 'Проверяю бота…'
        : `Выполняю шаг ${n}…`;
    if (!run.ready)
      return 'Начни с «Бот отвечает?»: без ответа бота «Дальше» не включится.';
    if (n === undefined)
      return 'Кейс пройден. Скажи агенту «готово» — он заберёт итог.';
    if (run.state(n) === 'waiting') {
      return `Сделай вручную: ${run.manual(n) ?? ''} — на своём устройстве или в другой вкладке, не здесь; затем «Дальше».`;
    }
    if (run.acted()) {
      return `Действие шага ${n} уже сделано: «Дальше» сверит, «Засчитать» — если на экране верно, «Повторить действие» — сделать его снова.`;
    }
    return `Следующий: шаг ${n} из ${run.total}.`;
  }

  private static range(count: number): number[] {
    return Array.from({ length: count }, (_, i) => i + 1);
  }

  /** Разметка панели: только элементы и `textContent`. */
  private static build(doc: Document): Parts {
    const el = <K extends keyof HTMLElementTagNameMap>(
      tag: K,
      className: string,
      text = '',
      css = '',
    ): HTMLElementTagNameMap[K] => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      node.style.cssText = css;
      return node;
    };
    const button = 'padding:4px 10px;margin:2px 4px 2px 0;cursor:pointer';
    const root = el(
      'section',
      'dmg-live',
      '',
      'position:fixed;top:8px;right:8px;width:340px;box-sizing:border-box;z-index:2147483000;display:flex;flex-direction:column;background:#fff;color:#222;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.25);font:13px/1.35 system-ui,sans-serif',
    );
    root.id = ROOT_ID;
    const head = el(
      'header',
      'dmg-live-head',
      '',
      'display:flex;justify-content:space-between;align-items:center;padding:8px 10px;cursor:move;border-bottom:1px solid #ddd;user-select:none',
    );
    const title = el('b', 'dmg-live-title');
    const fold = el('button', 'dmg-live-fold', 'Свернуть', button);
    fold.title = 'Ctrl+.';
    head.append(title, fold);
    const body = el(
      'div',
      'dmg-live-body',
      '',
      'display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow:auto;padding:6px 10px',
    );
    const status = el(
      'div',
      'dmg-live-status',
      '',
      'margin:4px 0;color:#555;flex:none',
    );
    const actions = el('div', 'dmg-live-actions', '', 'flex:none');
    const ping = el('button', 'dmg-live-ping', 'Бот отвечает?', button);
    ping.title = 'Ctrl+Enter';
    const next = el('button', 'dmg-live-next', 'Дальше', button);
    next.title = 'Ctrl+Enter';
    const accept = el('button', 'dmg-live-accept', 'Засчитать', button);
    accept.title = 'Проверка спорит, а на экране верно (Ctrl+Shift+Enter)';
    const repeat = el(
      'button',
      'dmg-live-repeat',
      'Повторить действие',
      button,
    );
    repeat.title =
      'Действие шага уже сделано — сделать его снова (Ctrl+Alt+Enter)';
    const steps = el(
      'ol',
      'dmg-live-steps',
      '',
      'list-style:none;padding:0;margin:6px 0;flex:3 1 0;min-height:2.5em;overflow:auto',
    );
    const noteStep = el(
      'select',
      'dmg-live-note-step',
      '',
      'width:100%;margin-top:4px;flex:none',
    );
    const note = el(
      'textarea',
      'dmg-live-note',
      '',
      'width:100%;box-sizing:border-box;margin-top:4px;resize:none;flex:1 1 0;min-height:3em',
    );
    note.rows = 3;
    note.placeholder = 'Замечание к шагу';
    note.title =
      'Ctrl+Space — сюда и обратно, Ctrl+Enter — сохранить, Esc — выйти, Alt+↑/↓ — шаг';
    const save = el('button', 'dmg-live-save', 'Сохранить замечание', button);
    save.title = 'Ctrl+Enter в поле замечания';
    const notes = el(
      'ul',
      'dmg-live-notes',
      '',
      'padding-left:16px;margin:4px 0;font-size:12px;flex:none',
    );
    const hint = el(
      'div',
      'dmg-live-keys',
      LiveKeys.HINT,
      'font-size:11px;color:#777;margin-top:4px;flex:none',
    );
    const handle = el(
      'div',
      'dmg-live-resize',
      '',
      'height:8px;flex:none;cursor:ns-resize;border-radius:0 0 10px 10px',
    );
    handle.title = 'Тяни — высота панели';
    actions.append(ping, next, accept, repeat);
    body.append(status, actions, steps, noteStep, note, save, notes, hint);
    root.append(head, body, handle);
    return {
      root,
      head,
      title,
      body,
      fold,
      status,
      actions,
      ping,
      next,
      accept,
      repeat,
      steps,
      noteStep,
      note,
      save,
      notes,
      hint,
      handle,
    };
  }
}
