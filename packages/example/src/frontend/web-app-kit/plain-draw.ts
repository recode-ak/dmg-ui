import { ExternalUrl } from 'dmg-ui';
import type { RegionStore } from './region-store';
import type { FormModel, ScreenModel } from './region-store.types';

const node = <K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  text?: string,
  children: readonly Node[] = [],
): HTMLElementTagNameMap[K] => {
  const created = document.createElement(tag);
  if (text !== undefined) created.textContent = text;
  created.append(...children);
  return created;
};

const button = (
  document: Document,
  label: string,
  disabled: boolean,
  click: () => void,
): HTMLButtonElement => {
  const created = node(document, 'button', label);
  created.type = 'button';
  created.disabled = disabled;
  created.addEventListener('click', click);
  return created;
};

const form = (
  document: Document,
  model: FormModel,
  store: RegionStore,
): HTMLFormElement => {
  const created = node(document, 'form');
  created.dataset.form = model.name;
  for (const field of model.fields) {
    const input = node(document, 'input');
    input.name = field.name;
    input.defaultValue = field.value;
    input.addEventListener('change', () => store.enter(field, input.value));
    created.append(
      node(document, 'label', field.label, [input]),
      ...field.issues.map((issue) => node(document, 'p', issue)),
    );
  }
  const submit = node(document, 'button', model.label);
  submit.type = 'submit';
  submit.disabled = model.disabled;
  created.append(submit);
  created.addEventListener('submit', (event) => {
    event.preventDefault();
    void store.send(model);
  });
  return created;
};

/** Разметка модуля без фреймворка — те же части, что у видов Svelte и React. */
export const drawScreen = (
  target: HTMLElement,
  model: ScreenModel,
  store: RegionStore,
): void => {
  const document = target.ownerDocument;
  const section = node(document, 'section');
  section.dataset.screen = model.screen ?? '';
  for (const text of [model.note, ...model.issues, ...model.lines]) {
    if (text !== undefined) section.append(node(document, 'p', text));
  }
  if (model.confirm !== undefined) {
    section.append(
      node(document, 'p', model.confirm.label),
      button(document, 'Да', false, () => void store.confirm()),
    );
  }
  for (const row of model.rows) {
    section.append(
      node(
        document,
        'div',
        undefined,
        row.map((item) =>
          button(document, item.label, !item.available, () => {
            void store.press(item);
          }),
        ),
      ),
    );
  }
  section.append(...model.forms.map((item) => form(document, item, store)));
  for (const link of model.links) {
    if (!ExternalUrl.isSafe(link.href)) continue;
    const anchor = node(document, 'a', link.label);
    anchor.href = link.href;
    section.append(anchor);
  }
  target.replaceChildren(section);
};
