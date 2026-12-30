import type { AddressJson } from 'dmg-ui';
import type { PageRegionName } from './page-client.types';
import type { PageSaid } from './page-words.types';

/** Действие с ушедшего экрана: не выполнено или неизвестно. */
export type PageLeftAct = {
  readonly region: PageRegionName;
  readonly address: AddressJson;
  /** Подпись экрана из описания. */
  readonly screen: string;
  /**
   * Имя дела «кнопка — строка» (D-UI-272): своя строка списка, а без неё —
   * та, которой открыли экран; нет обеих — подпись действия.
   */
  readonly action: string;
  /** Что сказано сейчас: слова меняются со связью. */
  readonly text: string;
};

/** Что область экрана скажет о таком действии: заметка есть всегда. */
export type PageUnmade = PageSaid & { readonly note: string };

/** Экран в области, о действиях которого говорят, пока его там нет. */
export type PageLeftPlace = {
  readonly region: PageRegionName;
  readonly address: AddressJson;
  /** Подпись экрана из описания. */
  readonly screen: string;
  /** Имя дела в строке: делу без своей строки списка — ещё и имя карточки. */
  readonly nameOf: (deed: string) => string;
};
