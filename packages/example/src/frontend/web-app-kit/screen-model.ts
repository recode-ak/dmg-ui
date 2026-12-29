import { ExternalUrl, type InputForm } from 'dmg-ui';
import type { ModuleRegion, PageForm } from 'dmg-ui/web-ui';
import type {
  FieldModel,
  FormModel,
  ScreenLines,
  ScreenModel,
} from './screen-model.types';

/** Ключ поля — от ключа формы: у новой формы поля заводятся заново. */
const fields = (key: string, form: InputForm | undefined): FieldModel[] =>
  form === undefined
    ? []
    : form
        .fields()
        .filter((field) => field.visible)
        .map((field) => ({
          key: `${key}:${field.name}`,
          name: field.name,
          label: field.label ?? field.name,
          value: field.value === undefined ? '' : String(field.value),
          issues: field.issues,
          form,
        }));

const formModel = (source: PageForm): FormModel => ({
  name: source.name,
  label: source.label,
  disabled: !source.available,
  reason: source.reason,
  fields: fields(source.key, source.form),
  source,
});

/**
 * Значение источника области → то, что выводит разметка. Общее для всех трёх
 * видов. Считается в отрисовке: бросок вида на данных ловит граница вида.
 * @see ./screen-model.test.ts
 */
export const screenModel = (
  { state, forms }: ModuleRegion,
  lines: ScreenLines,
): ScreenModel => {
  const screen = state.address?.screen;
  const data = state.view?.data;
  return {
    status: state.status,
    screen,
    params: state.address?.params,
    note: state.note ?? state.view?.refusal?.text,
    issues: state.issues.map((issue) => issue.text),
    confirm: state.confirm,
    lines:
      screen === undefined || data === undefined ? [] : lines(screen, data),
    // Действия строки нажимают кнопками строк.
    forms: forms.forms.filter((form) => form.row !== true).map(formModel),
    rows: forms.rows.flatMap((block) => block.rows),
    links: forms.links.flatMap(({ label, link }) =>
      ExternalUrl.isSafe(link) ? [{ label, href: link }] : [],
    ),
  };
};
