import { ControlIds } from '../../../frontend/web-kit/control-ids';
import type { LinkModel } from '../../../frontend/web-kit/link-model.types';
import type {
  ActionModel,
  CardBody,
  FormModel,
  RegionModel,
  SectionModel,
  TaskRowModel,
} from '../../../frontend/web-kit/region-model.types';
import type { BodyDomSpec } from './body-dom.types';
import { CLIENT_TEXTS } from './client-texts.const';
import { h } from './dom-element';
import { FormDom } from './form-dom';

/**
 * Построение тела области из модели: строки, карточка, зона «Выполнено»,
 * кнопки, ссылки и формы. Всё решает модель; здесь только элементы и обработчики.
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
        ];
      case 'card':
        return [
          ...this.card(body, model),
          this.actions(body.actions, model, (name) =>
            name === 'complete' ? this.complete(model) : this.run(name, model),
          ),
          ...BodyDom.links(body.links),
          ...body.forms.map((form) => this.form(form, model)),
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
        ];
    }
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
      rows.map((row) => this.row(row, model, withOpen)),
    );
  }

  /** `withOpen` — у строки есть кнопка «Открыть» и перетаскивание; галочка — всегда. */
  private row(
    row: TaskRowModel,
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
    if (!withOpen) return h('li', { class: 'row' }, [toggle, title, status]);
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
    const data = { 'focus-key': `action:${action.name}` };
    if (action.reason === undefined) {
      return h('button', {
        type: 'button',
        text: action.label,
        disabled: !action.enabled || model.revision === undefined,
        data,
        click: () => run(action.name),
      });
    }
    const id = ControlIds.reason(this.spec.name, action.name);
    return h('span', { class: 'action' }, [
      h('button', {
        type: 'button',
        text: action.label,
        title: action.reason,
        aria: { disabled: 'true', describedby: id },
        data,
      }),
      h('span', { class: 'reason', id, text: action.reason }),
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
