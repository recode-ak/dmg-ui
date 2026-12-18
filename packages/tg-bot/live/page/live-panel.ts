import { KChat } from './live-k-chat';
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

/** Знак шага в списке панели. */
const MARKS: Readonly<Record<LiveStepState, string>> = {
  done: '✓',
  failed: '✗',
  accepted: '≈',
  current: '▶',
  waiting: '…',
  pending: '·',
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
  readonly ping: HTMLButtonElement;
  readonly next: HTMLButtonElement;
  readonly accept: HTMLButtonElement;
  readonly repeat: HTMLButtonElement;
  readonly steps: HTMLElement;
  readonly noteStep: HTMLSelectElement;
  readonly note: HTMLTextAreaElement;
  readonly save: HTMLButtonElement;
  readonly notes: HTMLElement;
};

/**
 * Панель живого прогона во вкладке web Telegram (D-UI-214): шаг 0 «бот
 * отвечает», «Дальше», «Засчитать», замечание к шагу; перетаскивается за
 * шапку и сворачивается; клавиши из панели чату не уходят. Наружу —
 * `globalThis.dmgLive`: `report()` и хуки `on`.
 * @see browser/live-panel.browser.test.ts
 */
export class LivePanel {
  private constructor(
    private readonly doc: Document,
    private readonly run: LiveRun,
    private readonly parts: Parts,
    private readonly broken: readonly string[],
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
    const panel = new LivePanel(doc, run, parts, broken);
    const unmount = panel.attach(scope);
    scope.dmgLive = {
      report: () => run.report(),
      on: run.on,
      unmount,
    };
    panel.render();
    return broken.length > 0
      ? `${PREFIX}: разметка web Telegram сменилась — не найдено: ${broken.join(', ')}`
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
      parts.fold.textContent = parts.body.hidden ? 'Развернуть' : 'Свернуть';
      parts.root.dataset.folded = String(parts.body.hidden);
    });
    parts.head.addEventListener('pointerdown', (event) => this.drag(event));
    // Клавиши из панели не всплывают к web Telegram: Esc закрыл бы чат, ввод ушёл бы в его поле.
    const keys = (event: Event) => {
      if (event.target instanceof Node && parts.root.contains(event.target)) {
        event.stopImmediatePropagation();
      }
    };
    const kinds = ['keydown', 'keypress', 'keyup'] as const;
    for (const kind of kinds) scope.addEventListener(kind, keys, true);
    this.doc.body.append(parts.root);
    return () => {
      this.run.stop();
      for (const kind of kinds) scope.removeEventListener(kind, keys, true);
      parts.root.remove();
      delete scope.dmgLive;
    };
  }

  /** Перетаскивание за шапку: панель — там, где её отпустили. */
  private drag(start: PointerEvent): void {
    if (start.target instanceof HTMLButtonElement) return;
    const { root } = this.parts;
    const box = root.getBoundingClientRect();
    const dx = start.clientX - box.left;
    const dy = start.clientY - box.top;
    const move = (event: PointerEvent) => {
      root.style.left = `${event.clientX - dx}px`;
      root.style.top = `${event.clientY - dy}px`;
      root.style.right = 'auto';
    };
    const stop = () => {
      this.doc.removeEventListener('pointermove', move);
      this.doc.removeEventListener('pointerup', stop);
    };
    this.doc.addEventListener('pointermove', move);
    this.doc.addEventListener('pointerup', stop);
    start.preventDefault();
  }

  private render(): void {
    const { parts, run } = this;
    const broken = this.broken.length > 0;
    parts.ping.disabled = broken || run.running;
    parts.next.disabled = broken || !run.canNext();
    parts.accept.disabled = broken || !run.canNext();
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
        item.textContent = `шаг ${note.step}${note.who === undefined ? '' : ` (${note.who})`}: ${note.comment}`;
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
    item.textContent = `${MARKS[state]} ${n}. ${run.label(n)}`;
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
      return `Разметка web Telegram сменилась — не найдено: ${this.broken.join(', ')}. Нужен выпуск пакета.`;
    }
    const n = run.current();
    if (run.running)
      return n === undefined || !run.ready
        ? 'Проверяю бота…'
        : `Выполняю шаг ${n}…`;
    if (!run.ready)
      return 'Начни с «Бот отвечает?»: без ответа бота «Дальше» не включится.';
    if (n === undefined) return 'Кейс пройден.';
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
      'position:fixed;top:8px;right:8px;width:340px;max-height:calc(100vh - 16px);z-index:2147483000;display:flex;flex-direction:column;background:#fff;color:#222;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.25);font:13px/1.35 system-ui,sans-serif',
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
    head.append(title, fold);
    const body = el(
      'div',
      'dmg-live-body',
      '',
      'display:flex;flex-direction:column;min-height:0;overflow:auto;padding:6px 10px',
    );
    const status = el('div', 'dmg-live-status', '', 'margin:4px 0;color:#555');
    const ping = el('button', 'dmg-live-ping', 'Бот отвечает?', button);
    const next = el('button', 'dmg-live-next', 'Дальше', button);
    const accept = el('button', 'dmg-live-accept', 'Засчитать', button);
    accept.title = 'Проверка спорит, а на экране верно';
    const repeat = el(
      'button',
      'dmg-live-repeat',
      'Повторить действие',
      button,
    );
    repeat.title = 'Действие шага уже сделано — сделать его снова';
    const steps = el(
      'ol',
      'dmg-live-steps',
      '',
      'list-style:none;padding:0;margin:6px 0;max-height:45vh;overflow:auto',
    );
    const noteStep = el(
      'select',
      'dmg-live-note-step',
      '',
      'width:100%;margin-top:4px',
    );
    const note = el(
      'textarea',
      'dmg-live-note',
      '',
      'width:100%;box-sizing:border-box;margin-top:4px;resize:vertical',
    );
    note.rows = 3;
    note.placeholder = 'Замечание к шагу';
    const save = el('button', 'dmg-live-save', 'Сохранить замечание', button);
    const notes = el(
      'ul',
      'dmg-live-notes',
      '',
      'padding-left:16px;margin:4px 0;font-size:12px',
    );
    body.append(
      status,
      el('div', 'dmg-live-actions'),
      steps,
      noteStep,
      note,
      save,
      notes,
    );
    body.children[1]?.append(ping, next, accept, repeat);
    root.append(head, body);
    return {
      root,
      head,
      title,
      body,
      fold,
      status,
      ping,
      next,
      accept,
      repeat,
      steps,
      noteStep,
      note,
      save,
      notes,
    };
  }
}
