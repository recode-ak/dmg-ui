import type { AnyScreenDef } from './screen-def.types';
import type { AnyUiAppDef } from './ui-app-def.types';

/**
 * Экраны приложения UI — экраны его сторис и его входов (D-UI-284): по ним
 * считаются реестры модулей, вызовы и подписки сервера, а также то, что
 * канал строит по экранам. Цели переходов, исходов и ссылок уведомлений и
 * отрезанные сторис список не расширяют; вклады мест добавляют операции, а не
 * экраны.
 * @see ./app-screens.test.ts
 */
export class AppScreens {
  /** Каждый экран один раз: сначала сторис по порядку, затем входы. */
  static of(app: AnyUiAppDef): readonly AnyScreenDef[] {
    return [
      ...new Set([
        ...app.stories.flatMap((story) => story.screens),
        ...Object.values(app.entries).map((entry) => entry.address.screen),
      ]),
    ];
  }
}
