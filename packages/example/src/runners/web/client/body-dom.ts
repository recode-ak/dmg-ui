import { ControlIds } from '../../../frontend/web-kit/control-ids';
import type { LinkModel } from '../../../frontend/web-kit/link-model.types';
import type {
  ActionModel,
  CardBody,
  FormModel,
  RegionModel,
  RowBlockModel,
  RowButtonModel,
  SectionModel,
  TaskRowModel,
} from '../../../frontend/web-kit/region-model.types';
import type { BodyDomSpec } from './body-dom.types';
import { CLIENT_TEXTS } from './client-texts.const';
import { h } from './dom-element';
import { FormDom } from './form-dom';

/**
 * Построение тела области из модели: строки, карточка, зона «Выполнено»,
 * кнопки, ссылки, формы и блоки строк (у строки — кнопки её действий).
 * Всё решает модель; здесь только элементы и обработчики.
 * Формы подписаны на форму ядра (`FormDom`): тело пересоздаётся — подписки
 * снимает `dispose`. Текст людей — через `h`: `textContent` и `value`.
 */
export class BodyDom {
  private forms: FormDom[] = [];

  constructor(private readonly spec: BodyDomSpec) {}

  /** Снять подписки форм прежнего тела: перед пересозданием или закрытием области. */
  dispose(): void {
    for (const form of this.forms) form.dispose();
    this.forms = [];
  }

  build(model: RegionModel): HTMLElement[] {
    const body = model.body;
    if (body === undefined) return [];
    switch (body.kind) {
      case 'list':
        return [
          this.rows(body.rows, model, true),
          ...(body.empty === undefined
            ? []
            : [h('p', { class: 'empty', text: body.empty })]),
          this.actions(body.actions, model, (name) => this.run(name, model)),
          ...BodyDom.links(body.links),
          ...body.forms.map((form) => this.form(form, model)),
          ...this.blocks(body.blocks, model),
        ];
      case 'card':
        return [
          ...this.card(body, model),
          this.actions(body.actions, model, (name) =>
            name === 'complete' ? this.complete(model) : this.run(name, model),
          ),
          ...BodyDom.links(body.links),
          ...body.forms.map((form) => this.form(form, model)),
          ...this.blocks(body.blocks, model),
        ];
      case 'assigned':
        return [
          this.rows(body.rows, model, false),
          ...(body.empty === undefined
            ? []
            : [h('p', { class: 'empty', text: body.empty })]),
          this.actions(body.actions, model, (name) => this.run(name, model)),
          ...BodyDom.links(body.links),
        ];
      case 'user':
        return [
          h('p', { class: 'title', text: body.userId }),
          h('p', { class: 'status', text: body.status }),
          ...BodyDom.links(body.links),
        ];
      case 'profile':
        return [
          h('p', { class: 'title', text: body.userId }),
          h('p', { class: 'status', text: body.status }),
          ...body.sections.map((section) => this.section(section, model)),
        ];
      case 'menu':
        return [
          this.actions(body.actions, model, (name) => this.run(name, model)),
          ...BodyDom.links(body.links),
          ...this.blocks(body.blocks, model),
        ];
    }
  }

  /** Блоки строк: строка списка — `li` с кнопками её действий по порядку. */
  private blocks(
    blocks: readonly RowBlockModel[],
    model: RegionModel,
  ): HTMLElement[] {
    return blocks.map((block) =>
      h(
        'ul',
        { class: 'row-block', data: { list: block.list } },
        block.rows.map((row, index) =>
          h(
            'li',
            { class: 'row' },
            row.map((button) => this.rowButton(button, index, model)),
          ),
        ),
      ),
    );
  }

  /**
   * Кнопка строки: ключ фокуса — по ключу строки, номер строки `index` —
   * только для id причины; нажатие — жест с входом кнопки по ревизии вида.
   */
  private rowButton(
    button: RowButtonModel,
    index: number,
    model: RegionModel,
  ): HTMLElement {
    return this.button(
      button,
      model,
      ControlIds.rowFocus(button.action, button.key),
      ControlIds.rowReason(this.spec.name, button.action, index),
      (revision) => {
        void this.spec.gestures.rowAction(this.spec.name, button, revision);
      },
    );
  }

  /**
   * Раздел другого модуля: строки показа, кнопки и ссылки вариантов, формы
   * вариантов с вводом.
   */
  private section(section: SectionModel, model: RegionModel): HTMLElement {
    return h('section', { class: 'plug', data: { plug: section.plug } }, [
      ...section.lines.map((line) => h('p', { class: 'line', text: line })),
      this.actions(section.actions, model, (name) => this.run(name, model)),
      ...BodyDom.links(section.links),
      ...section.forms.map((form) => this.form(form, model)),
    ]);
  }

  /**
   * Ссылки тела — кнопки-ссылки экрана (D-UI-168). Приглушённое тело их не
   * гасит: ссылка на сервер не идёт.
   */
  private static links(links: readonly LinkModel[]): HTMLElement[] {
    return links.map((link) => BodyDom.link(link));
  }

  /** Ссылка тела: безопасный адрес — `<a>` с `rel` и `target`, иначе просто текст (D-UI-142). */
  private static link(link: LinkModel): HTMLElement {
    return link.href === undefined
      ? h('span', { class: 'link', text: link.label })
      : h('a', { class: 'link', text: link.label, link });
  }

  private rows(
    rows: readonly TaskRowModel[],
    model: RegionModel,
    withOpen: boolean,
  ): HTMLElement {
    return h(
      'ul',
      { class: 'rows' },
      rows.map((row, index) => this.row(row, index, model, withOpen)),
    );
  }

  /**
   * `withOpen` — у строки есть кнопка «Открыть» и перетаскивание; галочка —
   * всегда; кнопки строки (`buttons`) — после них.
   */
  private row(
    row: TaskRowModel,
    index: number,
    model: RegionModel,
    withOpen: boolean,
  ): HTMLElement {
    const title = h('span', {
      class: row.done ? 'title done' : 'title',
      text: row.title,
    });
    const status = row.done
      ? h('span', { class: 'status', text: CLIENT_TEXTS.done })
      : undefined;
    const { gestures, drag, name } = this.spec;
    const toggle = h('input', {
      type: 'checkbox',
      checked: row.selected,
      disabled: !row.selectable,
      data: { 'focus-key': `toggle:${row.uuid}` },
    });
    toggle.addEventListener('change', () => {
      void gestures.toggleTask(row.uuid, name);
    });
    const buttons = row.buttons.map((button) =>
      this.rowButton(button, index, model),
    );
    if (!withOpen) {
      return h('li', { class: 'row' }, [toggle, title, status, ...buttons]);
    }
    const revision = model.revision;
    const open = h('button', {
      type: 'button',
      text: CLIENT_TEXTS.open,
      disabled: !row.openable || revision === undefined,
      data: { 'focus-key': `open:${row.uuid}` },
      click: () => {
        if (revision !== undefined) void gestures.openTask(row.uuid, revision);
      },
    });
    const item = h('li', { class: 'row', draggable: row.openable }, [
      toggle,
      title,
      status,
      open,
      ...buttons,
    ]);
    if (row.openable) drag.source(item, 'row', row.uuid);
    return item;
  }

  private card(body: CardBody, model: RegionModel): HTMLElement[] {
    const { drag } = this.spec;
    const head = h('div', { class: 'card-head', draggable: body.draggable }, [
      h('h3', { text: body.title }),
      h('span', {
        class: 'status',
        text: body.done ? CLIENT_TEXTS.statusDone : CLIENT_TEXTS.statusOpen,
      }),
    ]);
    if (body.draggable) drag.source(head, 'card', body.uuid);
    const zone = h('div', {
      class: body.zone === 'accepted' ? 'zone accepted' : 'zone',
      text:
        body.zone === 'accepted'
          ? CLIENT_TEXTS.zoneAccepted
          : CLIENT_TEXTS.zoneWaiting,
    });
    drag.target(
      zone,
      'card',
      () => body.dropEnabled,
      (taskId) => {
        if (taskId === body.uuid) this.complete(model);
      },
    );
    return [head, zone];
  }

  private actions(
    actions: readonly ActionModel[],
    model: RegionModel,
    run: (name: string) => void,
  ): HTMLElement {
    return h(
      'div',
      { class: 'actions' },
      actions.map((action) => this.action(action, model, run)),
    );
  }

  /**
   * Кнопка действия. Отключённое видом (`reason`) — фокусируемая, без `click`,
   * причина — подсказкой при наведении и скрытым текстом для скринридера;
   * пауза без причины — нативно отключённая.
   */
  private action(
    action: ActionModel,
    model: RegionModel,
    run: (name: string) => void,
  ): HTMLElement {
    return this.button(
      action,
      model,
      `action:${action.name}`,
      ControlIds.reason(this.spec.name, action.name),
      () => run(action.name),
    );
  }

  /**
   * Кнопка с причиной: отключённая видом (`reason`) — фокусируемая, без
   * `click`, причина — подсказкой и скрытым текстом с идентификатором `id`;
   * без причины — нативно отключённая, пока выключена или нет ревизии вида.
   */
  private button(
    control: Pick<ActionModel, 'label' | 'enabled' | 'reason'>,
    model: RegionModel,
    focus: string,
    id: string,
    press: (revision: number) => void,
  ): HTMLElement {
    const data = { 'focus-key': focus };
    if (control.reason === undefined) {
      const revision = model.revision;
      return h('button', {
        type: 'button',
        text: control.label,
        disabled: !control.enabled || revision === undefined,
        data,
        click: () => {
          if (revision !== undefined) press(revision);
        },
      });
    }
    return h('span', { class: 'action' }, [
      h('button', {
        type: 'button',
        text: control.label,
        title: control.reason,
        aria: { disabled: 'true', describedby: id },
        data,
      }),
      h('span', { class: 'reason', id, text: control.reason }),
    ]);
  }

  /** Кнопка действия без полей по ревизии показанного вида. */
  private run(action: string, model: RegionModel): void {
    if (model.revision === undefined) return;
    void this.spec.gestures.runAction(this.spec.name, action, model.revision);
  }

  /** «Выполнить» карточки — жестом с итогом до ответа. */
  private complete(model: RegionModel): void {
    if (model.revision === undefined) return;
    void this.spec.gestures.completeTask(this.spec.name, model.revision);
  }

  /** Форма с полями: своя подписка на форму ядра, снимается вместе с телом. */
  private form(form: FormModel, model: RegionModel): HTMLElement {
    const dom = new FormDom(this.spec, form.name, model.revision);
    this.forms.push(dom);
    return dom.build(form);
  }
}
