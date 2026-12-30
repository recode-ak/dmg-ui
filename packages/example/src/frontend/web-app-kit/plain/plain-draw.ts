import {
  checkScreen,
  confirmYes,
  declineQuestion,
  pickRow,
  pressRow,
  sendForm,
} from '../screen-acts';
import { formClass, questionName, screenLayout } from '../screen-model';
import type {
  FieldModel,
  FormModel,
  ItemModel,
  RowButtonModel,
  ScreenModel,
} from '../screen-model.types';
import type { ScreenSession } from '../screen-session';
import { SCREEN_WORDS } from '../screen-texts.const';

/** Действия области, нажимаемые из разметки. */
export type ScreenActions = Pick<
  ScreenSession,
  'send' | 'press' | 'confirm' | 'decline' | 'check'
>;

/** Что должно стоять на странице: узел с тем же ключом переживает обновление. */
type Part = {
  readonly key: string;
  readonly tag: keyof HTMLElementTagNameMap;
  readonly children?: readonly Part[];
  /** Свойства и обработчики узла — ставятся заново на каждой отрисовке. */
  apply?(element: HTMLElement): void;
};

/** Здесь рисуют сразу, ждать отрисовку не нужно. */
const drawn = async () => {};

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

/** Атрибут ставится и снимается; пустое значение — нет атрибута. */
const attr = (element: HTMLElement, name: string, value?: string): void => {
  if (value === undefined) element.removeAttribute(name);
  else element.setAttribute(name, value);
};

const text = (
  key: string,
  tag: keyof HTMLElementTagNameMap,
  content: string,
  attrs: Readonly<Record<string, string>> = {},
): Part => ({
  key,
  tag,
  apply: (element) => {
    for (const [name, value] of Object.entries(attrs)) {
      attr(element, name, value);
    }
    if (element.textContent !== content) element.textContent = content;
  },
});

const box = (
  key: string,
  tag: keyof HTMLElementTagNameMap,
  className: string,
  children: readonly Part[],
): Part => ({
  key,
  tag,
  apply: (element) => attr(element, 'class', className || undefined),
  children,
});

type Press = {
  readonly label: string;
  readonly className: string;
  readonly idle: boolean;
  readonly busy?: boolean;
  readonly type?: 'submit';
  /** По нему «Отмена» находит спросившую кнопку после перерисовки. */
  readonly ask?: string;
  /** `id` причины, почему нельзя. */
  readonly describedBy?: string;
  readonly click?: (from: HTMLElement) => void;
};

/** Строка под занятой кнопкой. */
const late = (key: string, busy: boolean): Part[] =>
  busy
    ? [
        text(`late:${key}`, 'p', SCREEN_WORDS.late, {
          class: 'dmg-note',
          'data-kind': 'late',
          role: 'status',
        }),
      ]
    : [];

/** Кнопка экрана: нельзя нажать — `aria-disabled`, фокус на ней остаётся. */
const button = (key: string, press: Press): Part => ({
  key,
  tag: 'button',
  ...(press.busy
    ? {
        children: [
          text('label', 'span', press.label, { class: 'dmg-label' }),
          text('busy', 'span', SCREEN_WORDS.sending, { class: 'dmg-busy' }),
        ],
      }
    : {}),
  apply: (element) => {
    const found = element as HTMLButtonElement;
    if (!press.busy && found.textContent !== press.label) {
      found.textContent = press.label;
    }
    attr(found, 'aria-busy', press.busy ? 'true' : undefined);
    found.type = press.type ?? 'button';
    attr(found, 'class', press.className);
    attr(found, 'aria-disabled', press.idle ? 'true' : undefined);
    attr(found, 'data-ask', press.ask);
    attr(found, 'aria-describedby', press.describedBy);
    const { click } = press;
    found.onclick = click === undefined ? null : () => click(found);
  },
});

/** Кнопка строки. */
const rowButton = (item: RowButtonModel, page: ScreenActions): Part =>
  button(item.key, {
    label: item.label,
    className: 'dmg-alt',
    ask: item.key,
    idle: item.idle,
    busy: item.busy,
    click: (from) => void pressRow(page, item.source, from, drawn),
  });

/** Разметка без фреймворка знает только текстовое поле. */
const field = (model: FieldModel): Part[] => {
  const id = `f-${model.key}`;
  // Замечания и подсказка названы описанием, а не частью имени поля.
  const described = [
    ...(model.hint === undefined ? [] : [`${id}-hint`]),
    ...model.issues.map((_, index) => `${id}-issue-${index}`),
  ].join(' ');
  return [
    box(`field:${model.key}`, 'label', 'dmg-field', [
      text('label', 'span', model.label, { id: `${id}-label` }),
      ...(model.hint === undefined
        ? []
        : [
            text('hint', 'small', model.hint, {
              class: 'dmg-sub',
              id: `${id}-hint`,
            }),
          ]),
      {
        key: 'input',
        tag: 'input',
        apply: (element) => {
          const input = element as HTMLInputElement;
          input.name = model.name;
          // Набранное человеком значение по умолчанию не заменяет.
          if (input.defaultValue !== model.value) {
            input.defaultValue = model.value;
          }
          input.disabled = model.disabled;
          attr(input, 'aria-labelledby', `${id}-label`);
          attr(input, 'aria-describedby', described || undefined);
          attr(
            input,
            'aria-invalid',
            model.issues.length > 0 ? 'true' : undefined,
          );
          input.oninput = () => model.binding.onInput(input.value);
        },
      },
    ]),
    ...model.issues.map((issue, index) =>
      text(`issue:${model.key}:${index}`, 'p', issue, {
        class: 'dmg-note',
        id: `${id}-issue-${index}`,
        'data-kind': 'wrong',
      }),
    ),
  ];
};

const form = (model: FormModel, page: ScreenActions): Part => {
  const { why } = model.button;
  const reason = (tag: 'p' | 'small') =>
    text('why', tag, why ?? '', {
      class: 'dmg-sub',
      id: model.whyId,
      'data-why': model.name,
    });
  return {
    key: `form:${model.name}`,
    tag: 'form',
    apply: (element) => {
      element.dataset.form = model.name;
      element.onsubmit = (event) => {
        event.preventDefault();
        void sendForm(page, model.source, element, drawn);
      };
    },
    children: [
      ...model.fields.flatMap(field),
      ...(model.fields.length === 0 && why !== undefined
        ? [reason('small')]
        : [
            button('submit', {
              label: model.button.label,
              className: formClass(model),
              ask: model.button.key,
              idle: model.button.idle,
              busy: model.button.busy,
              type: 'submit',
              describedBy: why === undefined ? undefined : model.whyId,
            }),
            ...late('submit', model.button.busy),
            ...(why === undefined ? [] : [reason('p')]),
          ]),
    ],
  };
};

/** Свёрнутая форма: замечание раскрывает, закрывает только человек. */
const fold = (
  model: FormModel,
  page: ScreenActions,
  className = 'dmg-fold',
  summary = '',
): Part => ({
  key: `fold:${model.name}`,
  tag: 'details',
  apply: (element) => {
    attr(element, 'class', className);
    if (model.open) (element as HTMLDetailsElement).open = true;
  },
  children: [
    text(
      'summary',
      'summary',
      model.button.label,
      summary === '' ? {} : { class: summary },
    ),
    form(model, page),
  ],
});

/** В строке свёрнутая форма — надписью с чертой, как соседние действия. */
const unfolding = (model: FormModel, page: ScreenActions): Part =>
  fold(model, page, 'app-add', 'dmg-alt');

const item = (row: ItemModel, page: ScreenActions): Part => {
  const { pick, open, detail, actions } = row;
  const busy =
    open?.busy === true || actions.some((action) => action.busy === true);
  return box(`item:${row.key}`, 'li', '', [
    box('main', 'div', 'app-pick', [
      ...(pick === undefined
        ? []
        : [
            box('pick', 'label', 'dmg-pick', [
              {
                key: 'box',
                tag: 'input',
                apply: (element) => {
                  const input = element as HTMLInputElement;
                  input.type = 'checkbox';
                  attr(input, 'aria-label', pick.label);
                  // Пока ответ идёт, отмеченное человеком не откатывается.
                  if (!pick.busy) input.checked = pick.chosen;
                  input.disabled = pick.idle;
                  input.onchange = () => pickRow(page, pick, input);
                },
              },
            ]),
          ]),
      // Форма внутри абзаца — не разметка: строка с формой-названием стоит блоком.
      box('name', row.opens === undefined ? 'p' : 'div', '', [
        row.opens !== undefined
          ? form(
              {
                ...row.opens,
                button: { ...row.opens.button, label: row.title },
              },
              page,
            )
          : open === undefined
            ? text('title', 'span', row.title)
            : rowButton(open, page),
        ...(detail === undefined ? [] : [text('detail', 'small', detail)]),
      ]),
    ]),
    ...(actions.length === 0 && row.forms === undefined
      ? []
      : [
          box('acts', 'div', 'app-acts', [
            ...actions.map((action) => rowButton(action, page)),
            ...(row.forms ?? []).map((found) =>
              found.fields.length === 0
                ? form(found, page)
                : unfolding(found, page),
            ),
          ]),
        ]),
    ...late('row', busy),
  ]);
};

/**
 * Вопрос перед действием: кнопка действия и «Отмена». Свой блок — чтобы фокус и
 * прокрутка вели к вопросу целиком.
 */
const confirm = (model: ScreenModel, page: ScreenActions): Part[] => {
  if (model.confirm === undefined) return [];
  const { label, about, description, yes, no } = model.confirm;
  return [
    {
      key: 'question',
      tag: 'div',
      apply: (element) => {
        attr(element, 'class', 'app-question');
        attr(element, 'data-question', '');
        attr(element, 'tabindex', '-1');
        attr(element, 'role', 'group');
        attr(element, 'aria-label', questionName({ label, about }));
      },
      children: [
        text('confirm', 'p', label, { class: 'dmg-part' }),
        ...(about === undefined
          ? []
          : [text('confirm-row', 'p', about, { class: 'app-about' })]),
        text('confirm-about', 'p', description, { class: 'dmg-sub' }),
        box('confirm-acts', 'div', 'dmg-acts', [
          button('yes', {
            label: yes.label,
            className: 'dmg-go',
            idle: yes.idle,
            busy: yes.busy,
            click: (from) => void confirmYes(page, from, drawn),
          }),
          button('no', {
            label: SCREEN_WORDS.no,
            className: 'dmg-alt',
            idle: no.idle,
            click: (from) => void declineQuestion(page, from, drawn),
          }),
        ]),
        ...late('yes', yes.busy),
      ],
    },
  ];
};

const facts = (model: ScreenModel): Part[] =>
  model.facts.length === 0
    ? []
    : [
        box(
          'facts',
          'dl',
          'dmg-facts',
          model.facts.map((fact) =>
            box(`fact:${fact.label}`, 'div', '', [
              text('term', 'dt', fact.label),
              text('text', 'dd', fact.text),
            ]),
          ),
        ),
      ];

const items = (model: ScreenModel, page: ScreenActions): Part[] => {
  if (model.items === undefined) return [];
  const { rows, none } = model.items;
  if (rows.length > 0) {
    return [
      box(
        'items',
        'ul',
        'dmg-rows',
        rows.map((row) => item(row, page)),
      ),
    ];
  }
  return none === '' ? [] : [text('none', 'p', none, { class: 'dmg-sub' })];
};

const link = ({ label, href }: ScreenModel['links'][number]): Part => ({
  key: `link:${href}`,
  tag: 'a',
  apply: (element) => {
    const anchor = element as HTMLAnchorElement;
    if (anchor.textContent !== label) anchor.textContent = label;
    attr(anchor, 'class', 'dmg-alt');
    anchor.href = href;
  },
});

/** Порядок и колонки — общие с видом Svelte, решает `screenLayout`. */
const parts = (model: ScreenModel, page: ScreenActions): Part[] => {
  const layout = screenLayout(model);
  const folded = layout.folded.map((found) => fold(found, page));
  const main = [
    ...(model.before === undefined
      ? []
      : [text('before', 'p', model.before, { class: 'dmg-sub' })]),
    ...(model.title === undefined
      ? []
      : [
          text('title', 'h1', model.title, {
            class: 'dmg-say',
            tabindex: '-1',
          }),
        ]),
    ...(model.below === undefined
      ? []
      : [text('below', 'p', model.below, { class: 'dmg-sub' })]),
    ...(model.hint === undefined
      ? []
      : [text('hint', 'p', model.hint, { class: 'dmg-sub' })]),
    ...(model.note === undefined
      ? []
      : [
          text('note', 'p', model.note, {
            class: 'dmg-note',
            role: 'status',
            tabindex: '-1',
            'data-answer': '',
          }),
        ]),
    ...(model.check === undefined
      ? []
      : [
          button('check', {
            label: model.check.label ?? SCREEN_WORDS.check,
            className: 'dmg-alt',
            idle: model.check.idle,
            click: (from) => void checkScreen(page, from, drawn),
          }),
        ]),
    ...model.issues.map((issue, index) =>
      text(`screen-issue:${index}`, 'p', issue, {
        class: 'dmg-note',
        tabindex: '-1',
        'data-answer': '',
      }),
    ),
    ...confirm(model, page),
    ...facts(model),
    ...layout.primary.map((found) => form(found, page)),
    ...items(model, page),
    ...model.rows.map((row, at) =>
      box(`row:${at}`, 'div', 'app-acts', [
        ...row.map((found) => rowButton(found, page)),
        ...late(
          'row',
          row.some((found) => found.busy),
        ),
      ]),
    ),
    ...(layout.actions.length === 0
      ? []
      : [
          box(
            'actions',
            'div',
            layout.acts,
            layout.actions.map((found) => form(found, page)),
          ),
        ]),
    ...model.links.map(link),
    ...(layout.beside ? [] : folded),
  ];
  return [
    box('layout', 'div', layout.beside ? 'app-beside' : '', [
      box('main', 'div', 'app-screen', main),
      ...(layout.beside ? [box('aside', 'div', 'app-aside', folded)] : []),
    ]),
  ];
};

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
        attr(element, 'class', 'app-screen');
      },
      children: parts(model, page),
    },
  ]);
};
