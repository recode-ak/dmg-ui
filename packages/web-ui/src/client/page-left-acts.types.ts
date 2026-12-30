import type { AddressJson } from 'dmg-ui';
import type { PageRegionName } from './page-client.types';
import type { PageGesture, PageSaid } from './page-words.types';

/** Действие с ушедшего экрана: не выполнено или неизвестно. */
export type PageLeftAct = {
  readonly region: PageRegionName;
  readonly address: AddressJson;
  /** Подпись экрана из описания. */
  readonly screen: string;
  /** Имя дела «кнопка — строка» (D-UI-272); строки нет — подпись действия. */
  readonly action: string;
  readonly text: string;
};

/** Что область экрана скажет о таком действии: заметка есть всегда. */
export type PageUnmade = PageSaid & { readonly note: string };

/** Строка списка и слова всех действий, которые она называет. */
export type PageLeftRow = {
  readonly act: PageLeftAct;
  readonly said: PageLeftWords[];
};

/** Слова об одном нажатии: области они достаются как исход этого нажатия. */
export type PageLeftWords = {
  readonly gesture: PageGesture;
  readonly said: PageSaid;
};
