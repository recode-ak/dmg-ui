import { LiveKeys } from './live-keys';

/** Элементы каркаса панели, которые перерисовываются. */
export type LivePanelParts = {
  readonly root: HTMLElement;
  readonly head: HTMLElement;
  readonly title: HTMLElement;
  readonly body: HTMLElement;
  readonly fold: HTMLButtonElement;
  readonly status: HTMLElement;
  readonly actions: HTMLElement;
  readonly ping: HTMLButtonElement;
  readonly next: HTMLButtonElement;
  readonly all: HTMLButtonElement;
  readonly accept: HTMLButtonElement;
  readonly repeat: HTMLButtonElement;
  readonly steps: HTMLElement;
  /** Ползунок между списком и областью замечаний. */
  readonly split: HTMLElement;
  /** Область замечаний: выбор, поле, «Сохранить», список. */
  readonly pane: HTMLElement;
  readonly noteStep: HTMLSelectElement;
  readonly note: HTMLTextAreaElement;
  readonly save: HTMLButtonElement;
  readonly notes: HTMLElement;
  readonly hint: HTMLElement;
  readonly handle: HTMLElement;
};

/** Каркас панели и его стили: только элементы, `textContent` и инлайн-стили. */
export class LiveParts {
  static readonly ROOT = 'dmg-live';
  private static readonly PLAIN =
    'padding:4px 10px;margin:2px 4px 2px 0;cursor:pointer';
  private static readonly NOTE =
    'display:block;width:100%;box-sizing:border-box;margin-top:4px;flex:none;height:56px;max-height:calc(100% - 92px);resize:vertical';
  private static readonly SAVE =
    `${LiveParts.PLAIN};align-self:flex-start;flex:none`;

  private constructor() {}

  static el<K extends keyof HTMLElementTagNameMap>(
    doc: Document,
    tag: K,
    className: string,
    text = '',
    css = '',
  ): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = text;
    node.style.cssText = css;
    return node;
  }

  /** «Дальше»: синяя, пока доступна. */
  static next(button: HTMLButtonElement, enabled: boolean): void {
    button.disabled = !enabled;
    button.style.cssText = enabled
      ? `${LiveParts.PLAIN};background:#1a66c9;color:#fff;border:1px solid #1a66c9;border-radius:4px`
      : LiveParts.PLAIN;
  }

  /** Фокус в поле замечания: клавиша Ctrl+Enter ведёт к «Сохранить». */
  static writing(parts: LivePanelParts, on: boolean): void {
    const { root, note, save, hint } = parts;
    root.dataset.writing = String(on);
    // Высота, до которой человек растянул поле, переживает смену стилей.
    const kept = `${LiveParts.NOTE};height:${note.style.height || '56px'}`;
    note.style.cssText = on
      ? `${kept};outline:2px solid #d79a1e;outline-offset:-1px`
      : kept;
    save.textContent = on
      ? 'Сохранить замечание · Ctrl+Enter'
      : 'Сохранить замечание';
    save.style.cssText = on
      ? `${LiveParts.SAVE};background:#ffe9b8;border:1px solid #d79a1e;border-radius:4px`
      : LiveParts.SAVE;
    hint.textContent = on ? LiveKeys.NOTE_HINT : LiveKeys.HINT;
  }

  static build(doc: Document): LivePanelParts {
    const el = <K extends keyof HTMLElementTagNameMap>(
      tag: K,
      className: string,
      text = '',
      css = '',
    ) => LiveParts.el(doc, tag, className, text, css);
    const button = (className: string, text: string, title = '') => {
      const node = el('button', className, text, LiveParts.PLAIN);
      node.title = title;
      return node;
    };
    const root = el(
      'section',
      'dmg-live',
      '',
      'position:fixed;top:8px;right:8px;width:340px;box-sizing:border-box;z-index:2147483000;display:flex;flex-direction:column;background:#fff;color:#222;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.25);font:13px/1.35 system-ui,sans-serif;text-align:left',
    );
    root.id = LiveParts.ROOT;
    const head = el(
      'header',
      'dmg-live-head',
      '',
      'display:flex;justify-content:space-between;align-items:center;padding:8px 10px;cursor:move;border-bottom:1px solid #ddd;user-select:none',
    );
    const title = el('b', 'dmg-live-title');
    const fold = button('dmg-live-fold', 'Свернуть', 'Ctrl+.');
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
    const ping = button('dmg-live-ping', 'Бот отвечает?', 'Ctrl+Enter');
    const next = button('dmg-live-next', 'Дальше', 'Ctrl+Enter');
    const all = button('dmg-live-all', 'Весь шаг', 'Ctrl+Alt+Enter');
    const accept = button(
      'dmg-live-accept',
      'Засчитать',
      'Проверка спорит, а на экране верно (Ctrl+Shift+Enter)',
    );
    const repeat = button(
      'dmg-live-repeat',
      'Повторить действие',
      'Действие шага уже сделано — сделать его снова (Ctrl+Alt+Shift+Enter)',
    );
    const steps = el(
      'ol',
      'dmg-live-steps',
      '',
      'list-style:none;padding:0;margin:6px 0;flex:1 1 0;min-height:90px;overflow:auto',
    );
    const split = el(
      'div',
      'dmg-live-split',
      '',
      'flex:none;height:11px;cursor:ns-resize;border-top:1px solid #ddd;touch-action:none;position:relative',
    );
    split.title = 'Тяни — больше места списку или замечаниям';
    split.append(
      el(
        'div',
        'dmg-live-grip',
        '',
        'position:absolute;left:50%;top:3px;width:44px;height:4px;margin-left:-22px;border-radius:2px;background:#aab3bc',
      ),
    );
    const pane = el(
      'div',
      'dmg-live-pane',
      '',
      'flex:none;display:flex;flex-direction:column;box-sizing:border-box;height:148px',
    );
    const noteStep = el(
      'select',
      'dmg-live-note-step',
      '',
      'width:100%;flex:none;padding-right:20px;text-overflow:ellipsis',
    );
    const note = el('textarea', 'dmg-live-note', '', LiveParts.NOTE);
    note.rows = 3;
    note.title =
      'Ctrl+Space — сюда и обратно, Ctrl+Enter — сохранить, Esc — выйти, Alt+↑/↓ — шаг';
    const save = button(
      'dmg-live-save',
      'Сохранить замечание',
      'Ctrl+Enter в поле замечания',
    );
    save.style.cssText = LiveParts.SAVE;
    const notes = el(
      'ul',
      'dmg-live-notes',
      '',
      'padding-left:16px;margin:4px 0 0;font-size:12px;flex:1 1 0;min-height:34px;overflow:auto',
    );
    notes.tabIndex = 0;
    notes.setAttribute('aria-label', 'Замечания');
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
    actions.append(ping, next, all, accept, repeat);
    pane.append(noteStep, note, save, notes);
    body.append(status, actions, steps, split, pane, hint);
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
      all,
      accept,
      repeat,
      steps,
      split,
      pane,
      noteStep,
      note,
      save,
      notes,
      hint,
      handle,
    };
  }
}
