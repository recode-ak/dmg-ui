import type { DraftStore } from 'dmg-ui/web-ui';

export type TabLeaveSpec = {
  /** Закрыть соединение. */
  disconnect(): void;
  /** Снять каркас: поздний ввод уже некуда. */
  unmount(): void;
  /** Забыть состояние человека в истории. */
  forget(): void;
  readonly drafts: Pick<DraftStore, 'keys' | 'remove'>;
  reload(): void;
};

/** Стереть набранное во вкладке: человек вышел, телефон могли отдать другому. */
export const forgetDrafts = (
  drafts: Pick<DraftStore, 'keys' | 'remove'>,
): void => {
  for (const key of drafts.keys()) drafts.remove(key);
};

/**
 * Уход вкладки. Человек вышел сам (`himself`) — набранное в этой вкладке
 * стирается: телефон могли отдать другому. Пришёл другой без отметки — остаётся.
 * @see ./tab-leave.test.ts
 */
export const leaveTab = (spec: TabLeaveSpec, himself: boolean): void => {
  spec.disconnect();
  spec.unmount();
  spec.forget();
  // После каркаса: снимаемый модуль уже не запишет стёртое.
  if (himself) forgetDrafts(spec.drafts);
  spec.reload();
};
