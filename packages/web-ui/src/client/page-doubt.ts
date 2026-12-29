import { FORM_TEXTS, type Refusal, RefusalText } from 'dmg-ui';
import { PAGE_NOTES } from './page-client.const';
import type { RegionMarks } from './page-client.types';

type Doubt = Required<Pick<RegionMarks, 'note' | 'check'>>;

const said = (check: string): Doubt => ({ note: check, check });

/**
 * Отметки области, когда действие могло записаться, хотя пришёл отказ
 * (D-UI-248); исход известен — `undefined`. Правило — `RefusalText.mayHaveRun`,
 * слова — `FORM_TEXTS`, те же, что у беседы (D-UI-245). `atField` — текст
 * отказа уже стоит у поля формы, в заметке его нет.
 * @see ./page-doubt.test.ts
 */
export const doubted = (
  refusal: Refusal,
  atField: boolean,
): Doubt | undefined => {
  if (!RefusalText.mayHaveRun(refusal)) return undefined;
  switch (refusal.reason) {
    case 'executed':
      return undefined;
    case 'input':
      return said(FORM_TEXTS.superseded);
    case 'in_progress':
      return said(`${FORM_TEXTS.stillRunning} ${FORM_TEXTS.check}`);
    default: {
      const check = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;
      return atField
        ? said(check)
        : { note: `${refusal.text}. ${check}`, check };
    }
  }
};

/** Отметки, когда экран всё менялся и срок проверки вышел: причины нет. */
export const outrun = (check: string): Doubt => ({
  note: `${PAGE_NOTES.unchecked}. ${check}`,
  check,
});

/** Отметки, когда проверить не удалось: `why` — отказ чтения, если он был. */
export const unchecked = (check: string, why?: string): Doubt => {
  const reason = (why ?? PAGE_NOTES.failed).replace(/[.!?…]$/, '');
  return { note: `${PAGE_NOTES.unchecked}: ${reason}. ${check}`, check };
};
