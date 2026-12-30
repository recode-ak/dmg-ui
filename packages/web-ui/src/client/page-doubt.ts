import { FORM_TEXTS, type Refusal, RefusalText } from 'dmg-ui';
import { PAGE_NOTES } from './page-client.const';
import { lasting } from './page-words';
import type { PageSaid } from './page-words.types';

const said = (
  key: string | undefined,
  check: string,
  { note = check, lost = PAGE_NOTES.unconfirmed, offline }: PageSaid = {},
): PageSaid => ({
  note,
  next: note,
  lost,
  ...(offline === undefined ? {} : { offline }),
  doubt: { key, check },
});

/** Ответа нет из-за обрыва: без связи — ждать, потом — сомнение (D-UI-244). */
export const interrupted = (key: string | undefined): PageSaid =>
  said(key, PAGE_NOTES.unconfirmed, { offline: PAGE_NOTES.interruptedAct });

/**
 * Слова области, когда действие могло записаться, хотя пришёл отказ
 * (D-UI-248); исход известен — `undefined`. Правило — `RefusalText.mayHaveRun`,
 * слова — `FORM_TEXTS`, те же, что у беседы (D-UI-245). `atField` — текст
 * отказа уже стоит у поля формы, в заметке его нет.
 * @see ./page-doubt.test.ts
 */
export const doubted = (
  refusal: Refusal,
  atField: boolean,
  key?: string,
): PageSaid | undefined => {
  if (!RefusalText.mayHaveRun(refusal)) return undefined;
  switch (refusal.reason) {
    case 'executed':
      return undefined;
    case 'input':
      return {
        ...lasting(FORM_TEXTS.superseded),
        offline: PAGE_NOTES.unconfirmedOffline,
        doubt: { key, check: FORM_TEXTS.superseded, unsaved: true },
      };
    case 'in_progress':
      return said(key, `${FORM_TEXTS.stillRunning} ${FORM_TEXTS.check}`);
    default: {
      const check = `${FORM_TEXTS.unsure} ${FORM_TEXTS.check}`;
      return said(
        key,
        check,
        atField ? {} : { note: `${refusal.text}. ${check}` },
      );
    }
  }
};
