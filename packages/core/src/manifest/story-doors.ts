import { PlugAction } from './plug-action';
import type { ScreenAction } from './screen-action';
import type { AnyScreenDef } from './screen-def.types';
import type { AnyStoryDef } from './story-def.types';
import type { AnyUiAppDef } from './ui-app-def.types';
import type { AnyUiSetDef } from './ui-set-def.types';

/**
 * Двери экранов приложения UI (D-UI-107): действие без UC, которое ведёт на
 * старт сторис приложения, связанной от сторис с этим экраном. Переход на
 * свой экран и сторис вне приложения дверью не считаются. Вариант-переход
 * вклада — дверь в сторис модуля вклада, на чей старт он ведёт
 * (`variantLeads`): связь объявляет потребитель, `leads` сторис экрана не
 * нужен (US-2) — та же норма, что у UI-03 и `AppReach`. Одно решение для
 * вида экземпляра (подсказка двери) и справки (`ScreenHelp`); без приложения
 * дверей нет. Доступность сторис не вычисляется (D-UI-94).
 */
export class StoryDoors {
  private constructor(
    /** Экран → сторис приложения из связей сторис с этим экраном, по порядку связей. */
    private readonly led: ReadonlyMap<AnyScreenDef, readonly AnyStoryDef[]>,
    private readonly app: AnyUiAppDef | undefined,
  ) {}

  /**
   * Связь варианта-перехода: сторис модуля вклада, чей старт — одна из целей
   * варианта, в порядке сторис модуля; у решения и ссылки — пусто.
   */
  static variantLeads(
    set: AnyUiSetDef,
    action: PlugAction,
  ): readonly AnyStoryDef[] {
    if (action.kind !== 'go') return [];
    const targets = new Set(action.targets());
    const module = set.modules.find((one) => one.plugs.includes(action.plug));
    return (module?.stories ?? []).filter((story) => targets.has(story.start));
  }

  static of(app: AnyUiAppDef | undefined): StoryDoors {
    const led = new Map<AnyScreenDef, AnyStoryDef[]>();
    if (app === undefined) return new StoryDoors(led, undefined);
    const inside = new Set(app.stories);
    for (const story of app.stories) {
      const leads = story.leads().filter((lead) => inside.has(lead));
      for (const screen of story.screens) {
        const known = led.get(screen) ?? [];
        for (const lead of leads) {
          if (!known.includes(lead)) known.push(lead);
        }
        led.set(screen, known);
      }
    }
    return new StoryDoors(led, app);
  }

  /** Сторис-цели действия экрана в порядке связей; не дверь — пусто. */
  of(screen: AnyScreenDef, action: ScreenAction): readonly AnyStoryDef[] {
    if (action.uc !== undefined) return [];
    const targets = action.targets().filter((target) => target !== screen);
    if (targets.length === 0 || this.app === undefined) return [];
    if (action instanceof PlugAction) {
      const inside = new Set(this.app.stories);
      return StoryDoors.variantLeads(this.app.set, action).filter(
        (story) => inside.has(story) && targets.includes(story.start),
      );
    }
    const led = this.led.get(screen) ?? [];
    return led.filter((story) => targets.includes(story.start));
  }

  /**
   * Подсказка действия: своя, иначе подсказка сторис-цели, если она ровно
   * одна. При двух и более целях подсказки нет — она описывала бы не ту
   * сторис; автор пишет `hint` у действия.
   */
  hint(screen: AnyScreenDef, action: ScreenAction): string | undefined {
    if (action.hint !== undefined) return action.hint;
    const [only, ...rest] = this.of(screen, action);
    return rest.length === 0 ? only?.hint : undefined;
  }
}
