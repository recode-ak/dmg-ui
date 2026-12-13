import type { ViewAvailability } from 'dmg-ui';

/**
 * Доступность формы и кнопки строки (D-UI-79, D-UI-98): вид решает, `offline`
 * и ожидание итога только гасят `available`. Причина — текст отключённого из
 * вида; у доступного её нет, своей причины канал не придумывает. Объект без
 * состояния (biome `noStaticOnlyClass`).
 */
export const PageAvailability = {
  of(
    view: ViewAvailability,
    paused: boolean,
  ): { readonly available: boolean; readonly reason?: string } {
    if (view.kind === 'disabled')
      return { available: false, reason: view.text };
    return { available: !paused };
  },
} as const;
