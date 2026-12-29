import type { FormJson, InputForm } from 'dmg-ui';

/** Записанное человеком: то, что сравнивают у двух состояний одной формы. */
type Typed = Pick<FormJson, 'values' | 'entered' | 'cleared' | 'secrets'>;

/**
 * Что отправили из живой формы: `ModulePage` кладёт набранное перед `settle`,
 * набор форм читает при «исполнено» и не теряет дописанное, пока ответ был в
 * пути. Не запомнено — исход забывает форму целиком.
 * @see ./page-form-sent.test.ts
 */
export class PageFormSent {
  private static readonly sent = new WeakMap<InputForm, FormJson>();

  static remember(form: InputForm, json: FormJson): void {
    PageFormSent.sent.set(form, json);
  }

  static of(form: InputForm): FormJson | undefined {
    return PageFormSent.sent.get(form);
  }

  /**
   * Набранное одной строкой: начальные значения и порядок имён не в счёт;
   * `names` — только эти поля.
   */
  static typed(json: Typed, names?: ReadonlySet<string>): string {
    const own = (list: readonly string[] = []) =>
      list.filter((name) => names?.has(name) ?? true).sort();
    return JSON.stringify([
      own(json.entered).map((name) => [name, json.values[name]]),
      own(json.cleared),
      own(json.secrets),
    ]);
  }

  /**
   * Тот же черновик под новым ключом запроса, в той же форме: `reset` даёт
   * ключ, набранное вводится заново — разметка и подписки на форму целы.
   * Значения секретов `reset` выбрасывает: пустой секрет — «оставить как
   * есть», а на сервере уже отправленный.
   */
  static renew(form: InputForm): void {
    const { values, entered, cleared = [] } = form.toJSON();
    form.reset();
    const names = new Set(form.fields().map((field) => field.name));
    for (const name of entered) {
      if (names.has(name)) form.enter(name, values[name] ?? '');
    }
    for (const name of cleared) {
      if (names.has(name)) form.clear(name);
    }
  }
}
