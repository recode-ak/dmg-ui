/** Шаг главного экрана со своими словами; нет — сам экран. */
export type ListStep = 'plan' | 'several';

/** Что вид списка помнит между показами. */
export type ListMemory = {
  step: ListStep | undefined;
  adding: boolean;
};
