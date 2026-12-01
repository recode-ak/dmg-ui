import type { FormSubmission } from 'dmg-ui';
import type { PageForm } from 'dmg-ui/web-ui';

/**
 * Итог нажатия «Отправить»: `idle` — нечего раскрывать (формы нет, полей нет,
 * вид не даёт ввод); `blocked` — форма не готова, замечания раскрыты, `focus` —
 * ключ первого поля с замечанием; `send` — готовый вход, ключ повтора и сама
 * форма: исход ложится на неё, а не на форму, которую покажет следующий кадр.
 */
export type FormPress =
  | { readonly kind: 'idle' }
  | { readonly kind: 'blocked'; readonly focus?: string }
  | {
      readonly kind: 'send';
      readonly submission: FormSubmission;
      readonly page: PageForm;
    };

/**
 * Что исход сделал с формой: `forgotten` — форма забыта, следующая новая;
 * `issues` — замечания серверного отказа раскрыты; `kept` — форма цела или
 * исход пришёл к форме, которой в области уже нет. `focus` — ключ поля, куда
 * поставить фокус: первое поле новой формы или поле с замечанием.
 */
export type FormSettled =
  | { readonly kind: 'forgotten'; readonly focus?: string }
  | { readonly kind: 'issues'; readonly focus?: string }
  | { readonly kind: 'kept' };
