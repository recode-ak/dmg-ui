/** Переход сторис: экран-источник, цель и действия источника по `id`. */
export type StoryMove = {
  readonly from: string;
  readonly to: string;
  readonly actions: readonly string[];
};
