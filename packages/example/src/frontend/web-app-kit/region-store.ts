import { ExternalUrl, type InputForm } from 'dmg-ui';
import type {
  ModulePage,
  ModuleRegion,
  PageForm,
  PageRowButton,
} from 'dmg-ui/web-ui';
import type {
  FieldModel,
  FormModel,
  ScreenLines,
  ScreenModel,
} from './region-store.types';

/** Номер живой формы: у новой формы поля получают новые ключи. */
const drafts = new WeakMap<InputForm, number>();
let draft = 0;

const draftOf = (form: InputForm): number => {
  let found = drafts.get(form);
  if (found === undefined) {
    draft += 1;
    found = draft;
    drafts.set(form, found);
  }
  return found;
};

const fields = (form: InputForm | undefined): FieldModel[] =>
  form === undefined
    ? []
    : form
        .fields()
        .filter((field) => field.visible)
        .map((field) => ({
          key: `${draftOf(form)}:${field.name}`,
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
  fields: fields(source.form),
  source,
});

/**
 * Область модуля → модель разметки и жесты над ней. Общее для всех трёх
 * видов: сами они только выводят. Модель — один объект, пока не менялись
 * область и формы. Методы — стрелки: их отдают в разметку без объекта.
 */
export class RegionStore {
  private readonly listeners = new Set<() => void>();
  private cached: { from: ModuleRegion; model: ScreenModel } | undefined;

  constructor(
    private readonly page: ModulePage,
    private readonly lines: ScreenLines,
  ) {}

  readonly get = (): ScreenModel => {
    const from = this.page.source.get();
    if (this.cached?.from !== from) {
      this.cached = { from, model: this.model(from) };
    }
    return this.cached.model;
  };

  /** Слушатель зовётся на смену области и на ввод в формах. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    const stop = this.page.source.subscribe(() => listener());
    return () => {
      this.listeners.delete(listener);
      stop();
    };
  };

  readonly enter = (field: FieldModel, text: string): void => {
    field.form.enter(field.name, text);
    this.changed();
  };

  readonly send = async (form: FormModel): Promise<void> => {
    await this.page.send(form.source);
    // Неготовая форма области не меняет, а замечания уже раскрыты.
    this.changed();
  };

  readonly press = async (button: PageRowButton): Promise<void> => {
    await this.page.press(button);
  };

  readonly confirm = async (): Promise<void> => {
    await this.page.confirm();
  };

  private changed(): void {
    this.cached = undefined;
    for (const listener of this.listeners) listener();
  }

  private model({ state, forms }: ModuleRegion): ScreenModel {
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
        screen === undefined || data === undefined
          ? []
          : this.lines(screen, data),
      // Действия строки нажимают кнопками строк.
      forms: forms.forms.filter((form) => form.row !== true).map(formModel),
      rows: forms.rows.flatMap((block) => block.rows),
      links: forms.links.flatMap(({ label, link }) =>
        ExternalUrl.isSafe(link) ? [{ label, href: link }] : [],
      ),
    };
  }
}
