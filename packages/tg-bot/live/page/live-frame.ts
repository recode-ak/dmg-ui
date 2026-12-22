/** Место и высота панели в окне, px: ширина постоянна (`LiveFrame.WIDTH`). */
export type LiveFrameBox = {
  readonly left: number;
  readonly top: number;
  readonly height: number;
};

/** Видимая область окна, px. */
export type LiveView = { readonly width: number; readonly height: number };

/**
 * Место и высота панели живого прогона (D-UI-214): разбор сохранённого во
 * вкладке (только числа; мусор — умолчания) и зажим в видимую область —
 * высота от `min` до края окна с отступом, панель не уходит за окно.
 */
export class LiveFrame {
  static readonly WIDTH = 340;
  /** Отступ от краёв окна. */
  static readonly GAP = 8;
  /** Высота по умолчанию, если окно позволяет. */
  static readonly HEIGHT = 520;
  /** Ключ во вкладке — отдельный от записей прогонов (`dmg-ui/live:<title>#<version>`). */
  static readonly KEY = 'dmg-ui/live:panel';

  private constructor() {}

  /** Сохранённое: поля — конечные неотрицательные числа, прочее отброшено. */
  static parse(raw: string | null): Partial<LiveFrameBox> {
    let value: unknown;
    try {
      value = JSON.parse(raw ?? '');
    } catch {
      return {};
    }
    // `Object(null)` — пустой объект; у числа, строки и массива этих полей нет.
    const source = Object(value) as Record<string, unknown>;
    const box: { -readonly [K in keyof LiveFrameBox]?: number } = {};
    for (const key of ['left', 'top', 'height'] as const) {
      const n = source[key];
      if (typeof n === 'number' && n >= 0 && n < Infinity) box[key] = n;
    }
    return box;
  }

  /** Сохранённое поверх умолчаний (справа сверху), зажатое в окно. */
  static resolve(
    saved: Partial<LiveFrameBox>,
    view: LiveView,
    min: number,
  ): LiveFrameBox {
    const { GAP, HEIGHT, WIDTH } = LiveFrame;
    return LiveFrame.clamp(
      {
        left: saved.left ?? view.width - WIDTH - GAP,
        top: saved.top ?? GAP,
        height: saved.height ?? HEIGHT,
      },
      view,
      min,
    );
  }

  /** Зажим: панель в окне, высота от `min` до нижнего края окна с отступом. */
  static clamp(box: LiveFrameBox, view: LiveView, min: number): LiveFrameBox {
    const { GAP, WIDTH } = LiveFrame;
    const within = (n: number, low: number, high: number) =>
      Math.min(Math.max(n, low), Math.max(low, high));
    const left = within(box.left, 0, view.width - WIDTH);
    const top = within(box.top, 0, view.height - min - GAP);
    const height = within(box.height, min, view.height - top - GAP);
    return { left, top, height };
  }
}
