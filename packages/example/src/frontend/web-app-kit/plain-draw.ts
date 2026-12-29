import { ExternalUrl } from 'dmg-ui';
import type { ModulePage } from 'dmg-ui/web-ui';
import type { FormModel, ScreenModel } from './screen-model.types';

/** Действия области, нажимаемые из разметки. */
export type ScreenActions = Pick<ModulePage, 'send' | 'press' | 'confirm'>;

/** Что должно стоять на странице: узел с тем же ключом переживает обновление. */
type Part = {
  readonly key: string;
  readonly tag: keyof HTMLElementTagNameMap;
  readonly children?: readonly Part[];
  /** Свойства и обработчики узла — ставятся заново на каждой отрисовке. */
  apply?(element: HTMLElement): void;
};

/** Ключи нарисованных узлов. */
const keys = new WeakMap<Node, string>();

/**
 * Приводит детей узла к перечню частей. Сначала уходят лишние, потом ставятся
 * новые: сохранённый узел не вынимается — фокус и выделение целы.
 */
const sync = (parent: HTMLElement, parts: readonly Part[]): void => {
  const wanted = new Set(parts.map((part) => part.key));
  const kept = new Map<string, HTMLElement>();
  for (const child of [...parent.childNodes] as HTMLElement[]) {
    const key = keys.get(child);
    if (key !== undefined && wanted.has(key)) kept.set(key, child);
    else child.remove();
  }
  parts.forEach((part, index) => {
    let element = kept.get(part.key);
    if (element === undefined) {
      element = parent.ownerDocument.createElement(part.tag);
      keys.set(element, part.key);
    }
    part.apply?.(element);
    if (part.children !== undefined) sync(element, part.children);
    const there = parent.childNodes[index];
    if (there !== element) parent.insertBefore(element, there ?? null);
  });
};

const text = (key: string, tag: 'p' | 'span', content: string): Part => ({
  key,
  tag,
  apply: (element) => {
    if (element.textContent !== content) element.textContent = content;
  },
});

const button = (
  key: string,
  label: string,
  disabled: boolean,
  click: () => void,
): Part => ({
  key,
  tag: 'button',
  apply: (element) => {
    const found = element as HTMLButtonElement;
    if (found.textContent !== label) found.textContent = label;
    found.type = 'button';
    found.disabled = disabled;
    found.onclick = click;
  },
});

const form = (model: FormModel, page: ScreenActions): Part => ({
  key: `form:${model.name}`,
  tag: 'form',
  apply: (element) => {
    element.dataset.form = model.name;
    element.onsubmit = (event) => {
      event.preventDefault();
      void page.send(model.source);
    };
  },
  children: [
    ...model.fields.flatMap((field): Part[] => [
      {
        key: `field:${field.key}`,
        tag: 'label',
        children: [
          text('label', 'span', field.label),
          {
            key: 'input',
            tag: 'input',
            apply: (element) => {
              const input = element as HTMLInputElement;
              input.name = field.name;
              // Набранное человеком значение по умолчанию не заменяет.
              if (input.defaultValue !== field.value) {
                input.defaultValue = field.value;
              }
              input.oninput = () => field.form.enter(field.name, input.value);
            },
          },
        ],
      },
      ...field.issues.map((issue, index) =>
        text(`issue:${field.key}:${index}`, 'p', issue),
      ),
    ]),
    {
      key: 'submit',
      tag: 'button',
      apply: (element) => {
        const submit = element as HTMLButtonElement;
        if (submit.textContent !== model.label) {
          submit.textContent = model.label;
        }
        submit.type = 'submit';
        submit.disabled = model.disabled;
      },
    },
  ],
});

const parts = (model: ScreenModel, page: ScreenActions): Part[] => [
  ...[model.note, ...model.issues, ...model.lines]
    .filter((line) => line !== undefined)
    .map((line, index) => text(`line:${index}`, 'p', line)),
  ...(model.confirm === undefined
    ? []
    : [
        text('confirm', 'p', model.confirm.label),
        button('yes', 'Да', false, () => void page.confirm()),
      ]),
  ...model.rows.map(
    (row, at): Part => ({
      key: `row:${at}`,
      tag: 'div',
      children: row.map((item) =>
        button(
          `${item.action}:${JSON.stringify(item.input)}`,
          item.label,
          !item.available,
          () => void page.press(item),
        ),
      ),
    }),
  ),
  ...model.forms.map((item) => form(item, page)),
  ...model.links
    .filter((link) => ExternalUrl.isSafe(link.href))
    .map(
      (link): Part => ({
        key: `link:${link.href}`,
        tag: 'a',
        apply: (element) => {
          const anchor = element as HTMLAnchorElement;
          if (anchor.textContent !== link.label) {
            anchor.textContent = link.label;
          }
          anchor.href = link.href;
        },
      }),
    ),
];

/**
 * Разметка модуля без фреймворка — те же части, что у видов Svelte и React.
 * Обновление правит нарисованное на месте.
 * @see ./plain-draw.test.ts
 */
export const drawScreen = (
  target: HTMLElement,
  model: ScreenModel,
  page: ScreenActions,
): void => {
  sync(target, [
    {
      key: `screen:${model.screen ?? ''}`,
      tag: 'section',
      apply: (element) => {
        element.dataset.screen = model.screen ?? '';
      },
      children: parts(model, page),
    },
  ]);
};
