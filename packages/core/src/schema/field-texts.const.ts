/**
 * Тексты, общие у формы и сервера: один текст в двух местах читался бы у них
 * по-разному. `required` — видимое требуемое поле пусто: причина `required` в
 * форме (`FORM_TEXTS.required`) и замечание сервера (`ActionInput.check`).
 */
export const FIELD_TEXTS = {
  required: 'Заполните',
} as const;
