import type { InstanceView } from 'dmg-ui';

/**
 * Те ли данные, что видел человек, нажимая на несвежем виде: данные и
 * состояние, а у формы (`form` — её действие) — ещё начальные значения и режим
 * правки своего действия. Чужие поля и доступность не сверяются: недоступному
 * ответит ядро с причиной.
 * @see ./page-seen.test.ts
 */
export const seenSame = (
  seen: InstanceView,
  fresh: InstanceView,
  form: string | undefined,
): boolean => {
  const shown = (view: InstanceView) => {
    const action = view.actions.find(({ name }) => name === form);
    return JSON.stringify([
      view.data,
      view.state,
      action?.fields,
      action?.editing,
    ]);
  };
  return shown(seen) === shown(fresh);
};
