import { ExternalUrl, FORM_TEXTS } from 'dmg-ui';
import {
  type PageConfirm,
  type PageForm,
  type PageRowButton,
  WidgetKeys,
} from 'dmg-ui/web-ui';
import type {
  ButtonModel,
  ConfirmModel,
  FieldModel,
  FormModel,
  ItemModel,
  ItemsModel,
  RowButtonModel,
  ScreenDraws,
  ScreenLayout,
  ScreenModel,
} from './screen-model.types';
import { ScreenSession, type SessionRegion } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';
import type { ScreenItems, ScreenShow } from './screen-views';

/**
 * Надпись страницы: без эмодзи в начале строки и подписи в «» — они от кнопок
 * бота.
 */
export const pageLabel = (label: string): string =>
  label.replace(
    /(?<=^|«)(?:\p{Extended_Pictographic}|\uFE0F|\u200D)+\s*/gu,
    '',
  );

/** Вид кнопки формы: главная, свёрнутая и действие по весу. */
export const formClass = ({
  place,
  weight,
}: Pick<FormModel, 'place' | 'weight'>): 'dmg-go' | 'dmg-even' | 'dmg-alt' => {
  if (place === 'primary') return 'dmg-go';
  return place === 'folded' ? 'dmg-even' : `dmg-${weight}`;
};

/**
 * Что где стоит: главная форма и действия — под строками, свёрнутые — справа.
 * Нет ни главной формы, ни строк — свёрнутые слева: справа от пустоты им не
 * место.
 */
export const screenLayout = ({
  forms,
  items,
  rows,
}: Pick<ScreenModel, 'forms' | 'items' | 'rows'>): ScreenLayout => {
  const at = (place: FormModel['place']) =>
    forms.filter((form) => form.place === place);
  const primary = at('primary');
  const folded = at('folded');
  const actions = at('action').toSorted(
    (a, b) => Number(b.weight === 'even') - Number(a.weight === 'even'),
  );
  return {
    primary,
    actions,
    acts: actions[0]?.weight === 'even' ? 'dmg-acts' : 'app-acts',
    folded,
    beside:
      folded.length > 0 &&
      (primary.length > 0 || (items?.rows.length ?? 0) > 0 || rows.length > 0),
  };
};

type Press = Pick<ButtonModel, 'idle' | 'busy'>;

/** Что с нажатием этого действия — сейчас. */
type Pressed = (name: string, input?: unknown) => Press;

const pressed = ({ state, past, busy }: SessionRegion): Pressed => {
  const halted = past || state.stale === 'offline';
  return (name, input) => {
    const waiting = busy.has(ScreenSession.key(state.address, name, input));
    return { idle: halted || waiting, busy: waiting };
  };
};

/** Кнопка у заметки: есть сомнение — «Проверить», иначе «Обновить». */
const offered = ({ state, past }: SessionRegion): ScreenModel['check'] => {
  if (!state.check && !state.catchUp) return undefined;
  const idle = past || state.refreshing;
  return state.check ? { idle } : { idle, label: SCREEN_WORDS.update };
};

const actionButton = (
  key: string,
  name: string,
  { label, available, reason }: PageForm | PageRowButton,
  press: Press,
): ButtonModel => ({
  key,
  name,
  label: pageLabel(label),
  idle: press.idle || !available,
  busy: press.busy,
  why: available ? undefined : reason,
});

/** `marks` — подпись строки несёт отметку выбора: её эмодзи не снимать. */
const rowButton = (
  source: PageRowButton,
  at: Pressed,
  marks: boolean,
): RowButtonModel => ({
  ...actionButton(
    `${source.action}:${JSON.stringify(source.input)}`,
    source.action,
    source,
    at(source.action, source.input),
  ),
  ...(marks ? { label: source.label } : {}),
  source,
});

/**
 * Контур — одному действию без полей: оно про отмеченные строки. Признак —
 * отметка стоит, действие доступно и спрашивает перед собой; имён действий
 * модель не знает.
 */
const weighed = (
  forms: readonly FormModel[],
  items: ItemsModel | undefined,
): readonly FormModel[] => {
  if (!items?.rows.some((row) => row.pick?.chosen)) return forms;
  const main = forms.find(
    ({ place, source }) =>
      place === 'action' && source.available && source.confirm !== undefined,
  );
  return forms.map((form) =>
    form === main ? { ...form, weight: 'even' } : form,
  );
};

/**
 * Замечания поля — раскрытые формой. До отправки — только «введи заново»:
 * без этого человек не знает, что секрет не пережил перезагрузку.
 */
const fieldsOf = (source: PageForm, press: Press): FieldModel[] => {
  const { form, key } = source;
  if (form === undefined) return [];
  return form
    .fields()
    .filter((field) => field.visible)
    .map((field) => {
      const binding = form.bind(field.name);
      const label = field.label ?? field.name;
      const reenter = binding.reason === FORM_TEXTS.reenter(label);
      const widget = WidgetKeys.of(binding);
      const unsaid = reenter && binding.issues.length === 0;
      return {
        key: `${key}:${field.name}`,
        name: field.name,
        label,
        hint: field.hint,
        value: binding.text,
        issues: unsaid ? [FORM_TEXTS.reenter(label)] : binding.issues,
        widget,
        binding,
        required: !field.optional,
        readonly: widget === 'secret' && press.busy,
        // Без связи причины нет: поле работает, печать не обрывается.
        disabled: !source.available && source.reason !== undefined,
      };
    });
};

/** Недоступное с причиной остаётся только у главного действия. */
const placeOf = (
  { primary, available, reason }: PageForm,
  fields: readonly FieldModel[],
): FormModel['place'] => {
  if (primary) return 'primary';
  if (!available && reason !== undefined) return 'none';
  return fields.length === 0 ? 'action' : 'folded';
};

/**
 * `main` — вид назвал это действие главным. Форма остаётся той же ссылкой: по
 * ней пакет узнаёт, что отправлять.
 */
const formModel = (
  source: PageForm,
  at: Pressed,
  scope: string,
  main: boolean,
): FormModel => {
  const press = at(source.name);
  const fields = fieldsOf(source, press);
  return {
    name: source.name,
    whyId: `why-${scope}-${source.name}`,
    place: main ? 'primary' : placeOf(source, fields),
    weight: 'alt',
    button: actionButton(source.name, source.name, source, press),
    fields,
    open: fields.some((field) => field.issues.length > 0),
    source,
  };
};

const itemsOf = (
  items: ScreenItems,
  buttons: readonly (readonly RowButtonModel[])[],
  pick: PageForm | undefined,
  at: Pressed,
  asked: boolean,
  forms: ReadonlyMap<string, FormModel>,
): ItemsModel => ({
  none: items.none,
  rows: items.rows.map((item, place): ItemModel => {
    const all = buttons[place] ?? [];
    const shown = all.filter(
      (button) => item.actions?.includes(button.name) ?? true,
    );
    // Названную в `opens` подпись не спрашиваем: в чате она бывает обрезана.
    const open =
      all.find(({ name }) => name === item.opens) ??
      shown.find(
        ({ source }) =>
          source.label === item.title ||
          source.label === SCREEN_WORDS.marked(item.title),
      );
    const marked =
      item.pick === undefined || pick === undefined || !items.pick
        ? undefined
        : {
            label: SCREEN_WORDS.pick(item.title),
            value: item.pick.value,
            chosen: item.pick.chosen,
            idle: asked || at(pick.name).idle || !pick.available,
            busy: at(pick.name, item.pick.value).busy,
            form: pick,
            field: items.pick.field,
          };
    const named = item.opens === undefined ? undefined : forms.get(item.opens);
    // Форма без полей с причиной выводит причину вместо кнопки: на месте
    // названия оно бы пропало. Такое действие стоит в ряду строки.
    const barred =
      named?.fields.length === 0 && named.button.why !== undefined
        ? named
        : undefined;
    const opens = barred === undefined ? named : undefined;
    // Прочее недоступное с причиной в строке не стоит.
    const own = (item.forms ?? [])
      .flatMap((name) => forms.get(name) ?? [])
      .filter((form) => form !== barred && form.place !== 'none')
      .concat(barred ?? [])
      .toSorted(
        (a, b) => Number(b.fields.length > 0) - Number(a.fields.length > 0),
      );
    return {
      ...(own.length === 0 ? {} : { forms: own }),
      ...(opens === undefined ? {} : { opens }),
      key: item.pick?.value ?? `${place}:${item.title}`,
      title: item.title,
      detail: item.detail,
      open: open === undefined ? undefined : { ...open, label: item.title },
      actions: shown.filter((button) => button !== open),
      pick: marked,
    };
  }),
});

/**
 * Название строки, о которой спрашивают: её кнопка с тем же действием и вводом
 * стоит на том же месте, что строка списка. Список обновился и строки нет или
 * действие не строки — названия нет.
 */
const aboutOf = (
  { action, input }: PageConfirm,
  blocks: SessionRegion['forms']['rows'],
  items: ScreenItems | undefined,
): string | undefined => {
  if (items === undefined || input === undefined) return undefined;
  const asked = JSON.stringify(input);
  const place = blocks
    .find((block) => block.list === items.list)
    ?.rows.findIndex((row) =>
      row.some(
        (button) =>
          button.action === action && JSON.stringify(button.input) === asked,
      ),
    );
  return place === undefined ? undefined : items.rows[place]?.title;
};

/** Имя вопроса для чтения с экрана: сам вопрос и о какой он строке. */
export const questionName = ({
  label,
  about,
}: Pick<ConfirmModel, 'label' | 'about'>): string =>
  about === undefined ? label : `${label} ${about}`;

const confirmOf = (
  { state, forms }: SessionRegion,
  at: Pressed,
  items: ScreenItems | undefined,
): ConfirmModel | undefined => {
  const { confirm } = state;
  if (confirm === undefined) return undefined;
  const press = at(confirm.action);
  // Кнопка называет действие: подпись формы или кнопки строки.
  const asker =
    forms.forms.find((form) => form.name === confirm.action) ??
    forms.rows
      .flatMap((block) => block.rows.flat())
      .find((button) => button.action === confirm.action);
  const about = aboutOf(confirm, forms.rows, items);
  return {
    label: pageLabel(confirm.label),
    ...(about === undefined ? {} : { about }),
    description: confirm.description,
    yes: {
      key: 'yes',
      name: confirm.action,
      label: asker === undefined ? SCREEN_WORDS.yes : pageLabel(asker.label),
      idle: press.idle,
      busy: press.busy,
      why: undefined,
    },
    no: { idle: press.busy },
  };
};

/**
 * Значение сеанса страницы → то, что выводит разметка. Общее для всех трёх
 * видов. Считается в отрисовке: бросок вида на данных ловит граница вида.
 * @see ./screen-model.test.ts
 */
export const screenModel = (
  region: SessionRegion,
  draws: ScreenDraws,
): ScreenModel => {
  const { state, forms } = region;
  const at = pressed(region);
  const screen = state.address?.screen;
  const draw = screen === undefined ? undefined : draws(screen);
  const data = state.view?.data;
  const show: ScreenShow =
    draw === undefined || data === undefined
      ? {}
      : draw.show(data, state.view?.state);
  const omit = new Set(show.omit);
  const { items } = show;
  const confirm = confirmOf(region, at, items);
  // Пока стоит вопрос, других действий в области нет.
  const asked = confirm !== undefined;
  const locals = new Set(
    forms.forms
      .filter((form) => form.kind === 'local')
      .map((form) => form.name),
  );
  const blocks = forms.rows.map((block) => ({
    list: block.list,
    rows: block.rows.map((row) =>
      row
        .filter(
          (button) =>
            !asked &&
            !omit.has(button.action) &&
            (button.available || button.reason === undefined),
        )
        .map((button) => rowButton(button, at, locals.has(button.action))),
    ),
  }));
  const pick = forms.forms.find(
    (form) => form.kind === 'local' && form.name === items?.pick?.form,
  );
  // Действия строки нажимают кнопками строк, отметку — в самой строке.
  const own = forms.forms
    .filter(
      (form) =>
        !asked && form.row !== true && form !== pick && !omit.has(form.name),
    )
    .map((form) =>
      formModel(
        form,
        at,
        region.scope,
        form.name === show.main && form.available,
      ),
    );
  // Названные в строке стоят там и больше нигде.
  const inRows = new Set(
    items?.rows.flatMap((row) => [...(row.forms ?? []), row.opens]),
  );
  const drawn =
    items === undefined
      ? undefined
      : itemsOf(
          items,
          blocks.find((block) => block.list === items.list)?.rows ?? [],
          pick,
          at,
          asked,
          new Map(own.map((form) => [form.name, form])),
        );
  const note = state.note ?? state.view?.refusal?.text;
  const title = show.title ?? draw?.title;
  return {
    status: state.status,
    screen,
    params: state.address?.params,
    title: title === undefined ? undefined : pageLabel(title),
    before: show.before,
    below: show.below,
    hint: show.noHint ? undefined : state.view?.hint,
    note: note === undefined ? undefined : pageLabel(note),
    check: offered(region),
    issues: state.issues.map((issue) => pageLabel(issue.text)),
    confirm,
    facts: show.facts ?? [],
    items: drawn,
    forms: weighed(
      own.filter((form) => !inRows.has(form.name)),
      drawn,
    ),
    rows: blocks
      .filter((block) => block.list !== items?.list)
      .flatMap((block) => block.rows)
      .filter((row) => row.length > 0),
    links: (asked ? [] : forms.links).flatMap(({ name, label, link }) =>
      !omit.has(name) && ExternalUrl.isSafe(link)
        ? [{ label: pageLabel(label), href: link }]
        : [],
    ),
  };
};
