import { ExternalUrl, FORM_TEXTS } from 'dmg-ui';
import { type PageForm, type PageRowButton, WidgetKeys } from 'dmg-ui/web-ui';
import type {
  ButtonModel,
  ConfirmModel,
  FieldModel,
  FormModel,
  ItemModel,
  ItemsModel,
  RowButtonModel,
  ScreenDraws,
  ScreenModel,
} from './screen-model.types';
import { ScreenSession, type SessionRegion } from './screen-session';
import { SCREEN_WORDS } from './screen-texts.const';
import type { ScreenItems, ScreenShow } from './screen-views';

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

const actionButton = (
  key: string,
  name: string,
  { label, available, reason }: PageForm | PageRowButton,
  press: Press,
): ButtonModel => ({
  key,
  name,
  label,
  idle: press.idle || !available,
  busy: press.busy,
  why: available ? undefined : reason,
});

const rowButton = (source: PageRowButton, at: Pressed): RowButtonModel => ({
  ...actionButton(
    `${source.action}:${JSON.stringify(source.input)}`,
    source.action,
    source,
    at(source.action, source.input),
  ),
  source,
});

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
        disabled: !source.available,
      };
    });
};

const formModel = (source: PageForm, at: Pressed, scope: string): FormModel => {
  const press = at(source.name);
  const fields = fieldsOf(source, press);
  return {
    name: source.name,
    whyId: `why-${scope}-${source.name}`,
    place: source.primary
      ? 'primary'
      : fields.length === 0
        ? 'action'
        : 'folded',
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
): ItemsModel => ({
  none: items.none,
  rows: items.rows.map((item, place): ItemModel => {
    const shown = (buttons[place] ?? []).filter(
      (button) => item.actions?.includes(button.name) ?? true,
    );
    const open = shown.find(
      (button) =>
        button.label === item.title ||
        button.label === SCREEN_WORDS.marked(item.title),
    );
    const marked =
      item.pick === undefined || pick === undefined || !items.pick
        ? undefined
        : {
            label: SCREEN_WORDS.pick(item.title),
            value: item.pick.value,
            chosen: item.pick.chosen,
            idle: at(pick.name).idle || !pick.available,
            busy: at(pick.name, item.pick.value).busy,
            form: pick,
            field: items.pick.field,
          };
    return {
      key: item.pick?.value ?? `${place}:${item.title}`,
      title: item.title,
      detail: item.detail,
      open: open === undefined ? undefined : { ...open, label: item.title },
      actions: shown.filter((button) => button !== open),
      pick: marked,
    };
  }),
});

const confirmOf = (
  { state }: SessionRegion,
  at: Pressed,
): ConfirmModel | undefined => {
  const { confirm } = state;
  if (confirm === undefined) return undefined;
  const press = at(confirm.action);
  return {
    label: confirm.label,
    description: confirm.description,
    yes: {
      key: 'yes',
      name: confirm.action,
      label: SCREEN_WORDS.yes,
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
  const blocks = forms.rows.map((block) => ({
    list: block.list,
    rows: block.rows.map((row) =>
      row
        .filter((button) => !omit.has(button.action))
        .map((button) => rowButton(button, at)),
    ),
  }));
  const pick = forms.forms.find(
    (form) => form.kind === 'local' && form.name === items?.pick?.form,
  );
  return {
    status: state.status,
    screen,
    params: state.address?.params,
    title: draw?.title,
    hint: state.view?.hint,
    note: state.note ?? state.view?.refusal?.text,
    check: state.check ? { idle: region.past || state.refreshing } : undefined,
    issues: state.issues.map((issue) => issue.text),
    confirm: confirmOf(region, at),
    facts: show.facts ?? [],
    items:
      items === undefined
        ? undefined
        : itemsOf(
            items,
            blocks.find((block) => block.list === items.list)?.rows ?? [],
            pick,
            at,
          ),
    // Действия строки нажимают кнопками строк, отметку — в самой строке.
    forms: forms.forms
      .filter(
        (form) => form.row !== true && form !== pick && !omit.has(form.name),
      )
      .map((form) => formModel(form, at, region.scope)),
    rows: blocks
      .filter((block) => block.list !== items?.list)
      .flatMap((block) => block.rows),
    links: forms.links.flatMap(({ label, link }) =>
      ExternalUrl.isSafe(link) ? [{ label, href: link }] : [],
    ),
  };
};
