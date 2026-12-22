import { LiveFrame, type LiveFrameBox } from './live-frame';
import { KChat, type KPart } from './live-k-chat';
import { type LiveKeyCommand, type LiveKeyPress, LiveKeys } from './live-keys';
import { type LivePanelParts, LiveParts } from './live-parts';
import { LiveRun } from './live-run';
import type {
  LiveConfig,
  LiveHooks,
  LivePlace,
  LiveReport,
  LiveStore,
  LiveTime,
} from './live-run.types';
import { LiveSteps } from './live-steps';
import { LiveWords } from './live-words';

/** Как часто на паузе пути сверяется живой экран, мс. */
const WATCH_MS = 500;

/** Начало итога встраивания: по нему агент узнаёт ответ панели. */
const PREFIX = 'dmg-ui/tg-bot/live';

/** Что панель оставляет во вкладке: итог и хуки — выход наружу, снятие — для повторного встраивания. */
type LiveHandle = {
  readonly report: () => LiveReport;
  readonly on: LiveHooks;
  readonly unmount: () => void;
};

type Scope = typeof globalThis & { dmgLive?: LiveHandle };

/**
 * Панель живого прогона во вкладке web Telegram (D-UI-214): шаг 0 «бот
 * отвечает», «Дальше» (путь — по действию), «Весь шаг», «Засчитать», замечание
 * к шагу; горячие клавиши
 * (`LiveKeys`); перетаскивается за шапку, тянется за нижний край, место и
 * высота — во вкладке (`LiveFrame`); клавиши из панели чату не уходят. Каркас —
 * `LiveParts`, список шагов — `LiveSteps`, слова — `LiveWords` (R-84).
 * Наружу — `globalThis.dmgLive`: `report()` и хуки `on`.
 * @see browser/live-panel.browser.test.ts
 */
export class LivePanel {
  /** Место и высота панели; свёрнута — высота не задана. */
  private frame: LiveFrameBox = { left: 0, top: 0, height: 0 };
  /** Где был фокус до Ctrl+Space: туда он возвращается из замечания. */
  private before: HTMLElement | undefined;
  /** Пройденные шаги, раскрытые или свёрнутые кликом. */
  private readonly opened = new Map<number, boolean>();
  /** Текущий шаг и его состояние, к которым список уже прокручен. */
  private shown: string | undefined;
  /**
   * Место замечания: закрепляется первым набранным знаком — пока поле пусто,
   * оно идёт за прогоном. Экран у места отдаёт прогон (`LiveRun.spot`).
   */
  private pin: LivePlace | undefined;
  /** Шаг замечания выбран человеком в списке: за прогоном не идёт. */
  private picked = false;
  /** Опрос живого экрана на паузе и то, что нарисовано. */
  private timer: ReturnType<Scope['setInterval']> | undefined;
  private seen: string | undefined;

  private constructor(
    private readonly doc: Document,
    private readonly run: LiveRun,
    private readonly parts: LivePanelParts,
    private readonly broken: readonly KPart[],
    private readonly store: LiveStore,
    private readonly chatCase: LiveConfig['case'],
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
    let panel: LivePanel | undefined;
    const run = new LiveRun(config, {
      chat: new KChat(doc, time),
      time,
      store,
      progress: () => panel?.progress(),
    });
    const broken = KChat.missing(doc);
    const parts = LiveParts.build(doc);
    const { title, version } = config.case;
    parts.title.textContent = `${title}, версия ${version}`;
    panel = new LivePanel(doc, run, parts, broken, store, config.case);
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
    for (const [button, mode] of [
      [parts.next, 'one'],
      [parts.all, 'all'],
    ] as const) {
      const go = act(() => this.run.next(mode));
      button.addEventListener('click', () => {
        if (this.writing()) parts.note.blur();
        return go();
      });
    }
    parts.accept.addEventListener(
      'click',
      act(() => this.run.accept()),
    );
    parts.repeat.addEventListener(
      'click',
      act(() => this.run.repeat('one')),
    );
    parts.save.addEventListener('click', () => this.saveNote());
    parts.fold.addEventListener('click', () => {
      parts.body.hidden = !parts.body.hidden;
      // Свой `display` тела сильнее `hidden`: прячется и он.
      parts.body.style.display = parts.body.hidden ? 'none' : 'flex';
      parts.handle.hidden = parts.body.hidden;
      parts.fold.textContent = parts.body.hidden ? 'Развернуть' : 'Свернуть';
      parts.root.dataset.folded = String(parts.body.hidden);
      this.place(scope, false);
      if (parts.body.hidden) return;
      this.shown = undefined;
      this.render();
    });
    // Фокус остаётся в поле замечания: его уход менял бы раскладку под кликом.
    const { fold, ping, next, all, accept, repeat, save } = parts;
    for (const button of [fold, ping, next, all, accept, repeat, save]) {
      button.addEventListener('pointerdown', (event) => event.preventDefault());
    }
    parts.note.addEventListener('focus', () => this.render());
    parts.note.addEventListener('blur', () => this.render());
    parts.note.addEventListener('input', () => this.typed());
    parts.noteStep.addEventListener('change', () => this.noted());
    parts.steps.addEventListener('click', (event) => this.toggle(event));
    parts.split.addEventListener('pointerdown', (event) => this.split(event));
    parts.head.addEventListener('pointerdown', (event) => this.drag(event));
    parts.handle.addEventListener('pointerdown', (event) => this.resize(event));
    const commands: Record<LiveKeyCommand, () => unknown> = {
      ping: act(() => this.run.ping()),
      next: act(() => this.run.next('one')),
      all: act(() => this.run.next('all')),
      accept: act(() => this.run.accept()),
      repeat: act(() => this.run.repeat('one')),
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
      // После снятия поля: его `blur` ещё перерисовывает панель.
      this.unwatch(scope);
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
      canRepeat: run.canRepeat(),
      paused: run.paused() !== undefined,
      done: run.current() === undefined,
    });
    if (action.kind === 'none') return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (action.kind === 'do') commands[action.command]();
    if (action.kind === 'blocked') {
      parts.status.textContent = `Сочетание недоступно: ${action.why}.`;
      this.show();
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
    if (parts.note.value === '') {
      parts.noteStep.value = String(this.run.noteStep());
    }
    parts.note.focus();
  }

  /** Фокус из замечания — туда, где был; текст поля остаётся. */
  private back(): void {
    const target = this.before;
    this.before = undefined;
    if (target?.isConnected) target.focus();
    else this.parts.note.blur();
  }

  /** Замечание — в прогон; список прокручен к сохранённому. */
  private saveNote(): void {
    const { note, noteStep, notes } = this.parts;
    const n = Number(noteStep.value);
    const saved = this.run.note(
      note.value,
      this.pin?.step === n ? this.pin : n,
    );
    note.value = '';
    this.pin = undefined;
    this.picked = false;
    this.render();
    if (saved !== undefined) notes.scrollTop = notes.scrollHeight;
  }

  /** Набрано в поле: непустое закрепляет место, пустое — снова идёт за прогоном. */
  private typed(): void {
    const { note, noteStep } = this.parts;
    if (note.value === '') {
      this.pin = undefined;
      this.notes();
    } else this.pin ??= this.run.mark(Number(noteStep.value));
  }

  /** Действие пути у замечания к шагу `n`: у закреплённого места или живое у текущего. */
  private after(n: number): string | undefined {
    const pin = this.pin?.step === n ? this.pin : undefined;
    if (pin === undefined && n !== this.run.current()) return undefined;
    return this.run.spot(pin ?? n).after;
  }

  /** Шаг замечания на `by` в пределах списка. */
  private shiftNote(by: number): void {
    const select = this.parts.noteStep;
    const at = select.selectedIndex + by;
    if (at < 0 || at >= select.options.length) return;
    select.selectedIndex = at;
    this.noted();
  }

  /** Выбран другой шаг замечания: место, подсказка поля и метка в списке. */
  private noted(): void {
    const top = this.parts.steps.scrollTop;
    const n = Number(this.parts.noteStep.value);
    this.picked = true;
    this.pin = this.parts.note.value === '' ? undefined : this.run.mark(n);
    this.parts.note.placeholder = `Замечание к ${LiveWords.toward(n, this.after(n))}`;
    this.parts.status.textContent = this.status();
    this.show();
    this.list(top);
  }

  /** Клик по строке пройденного или засчитанного раскрывает и сворачивает. */
  private toggle(event: Event): void {
    const item = (event.target as Element).closest<HTMLElement>(
      'li[data-step]',
    );
    const state = item?.dataset.state;
    const n = Number(item?.dataset.step);
    if (n < 1 || (state !== 'done' && state !== 'accepted')) return;
    this.opened.set(n, item?.dataset.open !== 'true');
    this.list(this.parts.steps.scrollTop);
  }

  /** Тянем ползунок: вверх — больше замечаниям; желаемое запомнено. */
  private split(start: PointerEvent): void {
    const { steps, pane } = this.parts;
    const from = pane.offsetHeight;
    const room = steps.offsetHeight + from;
    let moved = false;
    this.follow(start, (event, save) => {
      const by = event.clientY - start.clientY;
      moved ||= by !== 0;
      this.view(
        save,
        moved
          ? { ...this.frame, pane: LiveFrame.pane(from - by, room) }
          : this.frame,
      );
    });
  }

  /** Высота области замечаний по месту, что есть у неё и списка вместе. */
  private layout(): void {
    const { body, steps, pane } = this.parts;
    if (body.hidden) return;
    pane.style.height = `${LiveFrame.PANE}px`;
    const room = steps.offsetHeight + pane.offsetHeight;
    pane.style.height = `${LiveFrame.pane(this.frame.pane, room)}px`;
  }

  /** Сохранённое место — или пусто, если вкладка не даёт прочитать. */
  private safeRead(): string | null {
    try {
      return this.store.read(LiveFrame.KEY);
    } catch {
      return null;
    }
  }

  /**
   * Наименьшая высота, при которой поле замечания и «Сохранить» на виду: всё
   * тело при списке шагов `LIST` и области замечаний `PANE`; свёрнутая —
   * шапка и ручка.
   */
  private min(): number {
    const { head, body, status, actions, split, hint, handle } = this.parts;
    if (body.hidden) return head.offsetHeight + 20;
    const shown = [head, status, actions, split, hint, handle].reduce(
      (sum, part) => sum + part.offsetHeight,
      0,
    );
    // Отступы тела, статуса, списка шагов и подсказки.
    const gaps = 12 + 8 + 12 + 4;
    return shown + LiveFrame.LIST + LiveFrame.PANE + gaps;
  }

  /** Место и высота в окне (зажаты); `save` — запомнить во вкладке. */
  private place(
    scope: Scope,
    save: boolean,
    box: Partial<LiveFrameBox> = this.frame,
  ): void {
    const view = { width: scope.innerWidth, height: scope.innerHeight };
    this.frame = LiveFrame.resolve(box, view, this.min());
    this.fit(scope);
    if (!save) return;
    try {
      this.store.write(LiveFrame.KEY, JSON.stringify(this.frame));
    } catch {
      // Вкладка не даёт писать — панель работает без памяти места.
    }
  }

  /**
   * Видимое место: выбранное человеком (`frame`), но не ниже свежего минимума —
   * статус вырос, поле и «Сохранить» остаются на виду; `frame` не меняется.
   */
  private fit(scope: Scope): void {
    const { root, body } = this.parts;
    const view = { width: scope.innerWidth, height: scope.innerHeight };
    const box = LiveFrame.clamp(this.frame, view, this.min());
    root.style.left = `${box.left}px`;
    root.style.top = `${box.top}px`;
    root.style.right = 'auto';
    root.style.height = body.hidden ? '' : `${box.height}px`;
    this.layout();
  }

  /** `fit` в окне документа панели. */
  private show(): void {
    const scope = this.doc.defaultView as Scope | null;
    if (scope !== null) this.fit(scope);
  }

  /** Перетаскивание за шапку: панель — там, где её отпустили; место запомнено. */
  private drag(start: PointerEvent): void {
    if (start.target instanceof HTMLButtonElement) return;
    // От видимого места: при выросшем статусе панель стоит выше выбранного.
    const { offsetLeft: left, offsetTop: top } = this.parts.root;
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
    const height = this.parts.root.offsetHeight;
    let moved = false;
    this.follow(start, (event, save) => {
      const by = event.clientY - start.clientY;
      moved ||= by !== 0;
      this.view(
        save,
        moved ? { ...this.frame, height: height + by } : this.frame,
      );
    });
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
    const top = parts.steps.scrollTop;
    const broken = this.broken.length > 0;
    parts.ping.disabled = broken || run.running;
    LiveParts.next(parts.next, !broken && run.canNext());
    parts.all.disabled = broken || !run.canNext() || !run.rest();
    parts.accept.disabled = broken || !run.canAccept();
    parts.repeat.disabled = broken || !run.canRepeat();
    this.notes();
    parts.status.textContent = this.status();
    this.show();
    this.watch();
    this.list(top);
  }

  /** На паузе пути — опрос живого экрана; вне паузы таймера нет. */
  private watch(): void {
    const scope = this.doc.defaultView as Scope | null;
    if (scope === null) return;
    if (!this.run.ready || this.run.paused() === undefined) {
      this.unwatch(scope);
      return;
    }
    if (this.timer !== undefined) return;
    this.seen = this.run.peek();
    this.timer = scope.setInterval(() => this.look(), WATCH_MS);
  }

  private unwatch(scope: Scope): void {
    if (this.timer !== undefined) scope.clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Сменилось на паузе — перерисовка списка; прокрутка, фокус и поле прежние. */
  private look(): void {
    const key = this.run.peek();
    if (key === undefined || key === this.seen) return;
    this.seen = key;
    this.list(this.parts.steps.scrollTop);
  }

  /**
   * Уведомление о ходе шага: статус и список; пока поле замечания пусто, место
   * замечания идёт за прогоном.
   */
  private progress(): void {
    const top = this.parts.steps.scrollTop;
    if (this.parts.note.value === '') this.notes();
    this.parts.status.textContent = this.status();
    this.show();
    this.list(top);
  }

  /** Фокус — в поле замечания. */
  private writing(): boolean {
    return this.focused(this.parts.note);
  }

  /** Фокус у элемента панели — или отдан в чат на время отправки (`KChat`). */
  private focused(el: HTMLElement): boolean {
    return this.doc.activeElement === el || el.dataset.lent !== undefined;
  }

  /**
   * Область замечаний на месте: элементы не пересоздаются. Шаг замечания идёт
   * за прогоном, пока поле пусто; держится набранным, фокусом на списке шагов и
   * выбором человека (пока он в поле).
   */
  private notes(): void {
    const { parts, run } = this;
    const { noteStep, note } = parts;
    if (!this.writing() && note.value === '') this.picked = false;
    const held = this.picked || note.value !== '' || this.focused(noteStep);
    const at =
      held && noteStep.value !== '' ? Number(noteStep.value) : run.noteStep();
    const count = Math.min(Math.max(at, run.noteStep(), 1), run.total);
    const chosen = Math.min(Math.max(at, 1), count);
    // Очищено не набором (сохранено, скриптом) — место тоже свободно.
    if (note.value === '') this.pin = undefined;
    while (noteStep.options.length > count) noteStep.lastElementChild?.remove();
    for (let n = 1; n <= count; n += 1) {
      const option =
        noteStep.options[n - 1] ??
        noteStep.appendChild(this.doc.createElement('option'));
      option.value = String(n);
      const text = `К ${LiveWords.toward(n, this.after(n))}. ${this.short(n, run.label(n))}`;
      if (option.textContent !== text) option.textContent = text;
    }
    noteStep.value = String(chosen);
    note.placeholder = `Замечание к ${LiveWords.toward(chosen, this.after(chosen))}`;
    LiveParts.writing(parts, this.writing());
    for (const [i, saved] of run.report().notes.entries()) {
      const item =
        parts.notes.children[i] ??
        parts.notes.appendChild(this.doc.createElement('li'));
      const place =
        saved.after === undefined
          ? `${saved.step}. ${this.short(saved.step, saved.label)}`
          : LiveWords.place(saved.step, saved.after);
      item.textContent = `${place}: ${saved.comment}`;
      (item as HTMLElement).title = saved.label;
    }
  }

  /** Подпись шага `n` короткая. */
  private short(n: number, label: string): string {
    const step = this.chatCase.steps[n - 1];
    return step === undefined ? label : LiveWords.short(step, label);
  }

  /** Список шагов; прокрутка к текущему — только когда сменился он или его состояние. */
  private list(top: number): void {
    const { parts, run } = this;
    const { steps } = parts;
    steps.replaceChildren(
      ...LiveSteps.items(this.doc, {
        run,
        steps: this.chatCase.steps,
        opened: this.opened,
        pin: Number(parts.noteStep.value),
        writing: this.writing(),
      }),
    );
    if (parts.body.hidden) return;
    const n = run.current();
    const key = [
      n,
      n === undefined ? '' : LiveSteps.state(run, n),
      run.running,
      run.ready,
      run.record(0)?.status,
      this.writing(),
    ].join();
    if (key === this.shown) {
      steps.scrollTop = top;
      return;
    }
    this.shown = key;
    this.scrollToCurrent();
  }

  /**
   * Виден весь текущий шаг, над ним — предыдущий, если влезает; пишется
   * замечание — предыдущий сверху.
   */
  private scrollToCurrent(): void {
    const { run } = this;
    const { steps } = this.parts;
    if (!run.ready && run.record(0)?.status === 'failed') {
      steps.scrollTop = 0;
      return;
    }
    const at = run.current() ?? run.total;
    const current = steps.children[at] as HTMLElement;
    const previous = steps.children[at - 1] as HTMLElement;
    const bottom =
      current.offsetTop + current.offsetHeight + 4 - steps.clientHeight;
    const target = this.writing()
      ? previous.offsetTop
      : Math.max(previous.offsetTop, bottom);
    steps.scrollTop = Math.min(target, current.offsetTop) - steps.offsetTop;
  }

  private status(): string {
    const { run } = this;
    if (this.broken.length > 0) {
      return `Панель не находит: ${this.broken.map((part) => part.name).join(', ')}. Открыт ли чат с ботом в web.telegram.org/k/? Открой его кликом в списке и встрой заново; не помогло — скажи агенту.`;
    }
    const n = run.current();
    const step = this.chatCase.steps[(n ?? 0) - 1];
    if (run.running) {
      return n === undefined || step === undefined || !run.ready
        ? 'Проверяю бота…'
        : LiveWords.running(step, n, run.total, run.progress());
    }
    const paused = run.paused();
    if (!run.ready) {
      if (paused === undefined || step?.path === undefined) {
        return 'Начни с «Бот отвечает?»: без ответа бота «Дальше» не включится.';
      }
      // Запись шага 0 есть, только если проверку уже жали в этом встраивании.
      return run.record(0)?.status === 'failed'
        ? LiveWords.unanswered(step.path, paused.done)
        : LiveWords.reloaded(step.path, paused.done);
    }
    if (n === undefined || step === undefined)
      return 'Кейс пройден. Скажи агенту «готово» — он заберёт итог.';
    if (this.writing()) {
      const note = Number(this.parts.noteStep.value);
      return LiveWords.writing(note, n, this.after(note));
    }
    const state = LiveSteps.state(run, n);
    if (LiveSteps.awaited(run, n)) {
      return `Сделай вручную: ${run.manual(n) ?? ''} — на своём устройстве или в другой вкладке, не здесь; затем «Дальше».`;
    }
    if (paused !== undefined && step.path !== undefined) {
      return state === 'failed'
        ? LiveWords.broken(step.path, n, paused.done)
        : LiveWords.paused(step.path, n, run.total, paused.done);
    }
    if (state === 'failed') return LiveWords.failed(step, n, run.acted());
    if (run.acted()) {
      return `Действие шага ${n} уже сделано: «Дальше» сверит, «Засчитать» — если на экране верно, «Повторить действие» — сделать его снова.`;
    }
    return LiveWords.ahead(
      step,
      n,
      run.total,
      run.record(n - 1)?.status === 'done',
    );
  }
}
