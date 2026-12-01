import type { PageForm } from './page-form.types';

/**
 * Ворота «Отправить» — одна точка показа: кнопка включена, когда действие
 * доступно по виду и форма готова по снимку ядра. Причина — первой идёт
 * причина вида, затем причина снимка. Граница — сервер (D-UI-29): ворота —
 * подсказка показа, вход не заменяют.
 * @see ./form-submit-gate.test.ts
 */
export const FormSubmitGate = {
  of(page: PageForm): { enabled: boolean; reason?: string } {
    const snapshot = page.form?.snapshot();
    const reason = page.reason ?? snapshot?.reason;
    return {
      enabled: page.available && (snapshot?.ready ?? true),
      ...(reason === undefined ? {} : { reason }),
    };
  },
};
