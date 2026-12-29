import type { FormJson, InputForm } from 'dmg-ui';
import type { PageConfirm } from './page-view-state.types';

/** Записанное человеком: то, что сравнивают у двух состояний одной формы. */
type Typed = Pick<FormJson, 'values' | 'entered' | 'cleared' | 'secrets'>;

const sent = new WeakMap<InputForm, FormJson>();
/** Ключ запроса, с которым задан вопрос: в `PageConfirm` его нет. */
const asked = new WeakMap<PageConfirm, string>();

/**
 * Что отправили из живой формы: `ModulePage` кладёт набранное перед `settle`,
 * набор форм читает при «исполнено» и не теряет дописанное, пока ответ был в
 * пути. Не запомнено — исход забывает форму целиком.
 * Объект, а не класс (biome `noStaticOnlyClass`).
 * @see ./page-form-sent.test.ts
 */
export const PageFormSent = {
  /** Вопрос `confirm` задан вызовом с этим ключом запроса — кладёт клиент. */
  ask(confirm: PageConfirm, requestId: string): void {
    asked.set(confirm, requestId);
  },

  /** `undefined` — спросили не из формы: «Да» ничью форму не забывает. */
  askedBy(confirm: PageConfirm): string | undefined {
    return asked.get(confirm);
  },

  remember(form: InputForm, json: FormJson): void {
    sent.set(form, json);
  },

  of(form: InputForm): FormJson | undefined {
    return sent.get(form);
  },

  /**
   * Набранное одной строкой: начальные значения и порядок имён не в счёт;
   * `names` — только эти поля.
   */
  typed(json: Typed, names?: ReadonlySet<string>): string {
    const own = (list: readonly string[] = []) =>
      list.filter((name) => names?.has(name) ?? true).sort();
    return JSON.stringify([
      own(json.entered).map((name) => [name, json.values[name]]),
      own(json.cleared),
      own(json.secrets),
    ]);
  },

  /**
   * Тот же черновик под новым ключом запроса, в той же форме: `reset` даёт
   * ключ, набранное вводится заново — разметка и подписки на форму целы.
   * Значения секретов `reset` выбрасывает: пустой секрет — «оставить как
   * есть», а на сервере уже отправленный.
   */
  renew(form: InputForm): void {
    const { values, entered, cleared = [] } = form.toJSON();
    form.reset();
    const names = new Set(form.fields().map((field) => field.name));
    for (const name of entered) {
      if (names.has(name)) form.enter(name, values[name] ?? '');
    }
    for (const name of cleared) {
      if (names.has(name)) form.clear(name);
    }
  },
};
