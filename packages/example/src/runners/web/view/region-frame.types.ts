import type { FormSubmission } from 'dmg-ui';

/**
 * Итог нажатия «Отправить»: `idle` — нечего раскрывать (формы нет, полей нет,
 * вид не даёт ввод); `blocked` — форма не готова, замечания раскрыты, `focus` —
 * ключ первого поля с замечанием; `send` — готовый вход и ключ повтора.
 */
export type FormPress =
  | { readonly kind: 'idle' }
  | { readonly kind: 'blocked'; readonly focus?: string }
  | { readonly kind: 'send'; readonly submission: FormSubmission };
