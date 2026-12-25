import type { Address } from '../address/address';
import type { AppHelpCard, HelpCardSpec } from './help-cards.types';
import type { AnyUiAppDef } from './ui-app-def.types';

export type {
  AppHelpCard,
  HelpCardRule,
  HelpCardSpec,
} from './help-cards.types';

/**
 * Карточки справки приложения (D-UI-233): объявления `help` модулей, у
 * которых в приложении есть хоть одна сторис, — в порядке модулей набора и
 * ключей модуля. Ошибка объявления — бросок с именами модуля и карточки.
 * Право решает `visible` по субъекту; показ и своя карточка канала — дело
 * канала.
 *
 * @see help-cards.test.ts
 */
export class HelpCards {
  private constructor(readonly all: readonly AppHelpCard[]) {}

  static of(app: AnyUiAppDef): HelpCards {
    const present = app.set.modules.filter((module) =>
      module.stories.some((story) => app.stories.includes(story)),
    );
    const cards = present.flatMap((module) =>
      Object.entries(module.help).map(([name, spec]) =>
        HelpCards.card(app, module.name, name, spec),
      ),
    );
    const keys = cards.map((card) => card.key);
    const twice = keys.find((key, i) => keys.indexOf(key) !== i);
    if (twice !== undefined) {
      throw new Error(`HelpCards: карточка ${twice} объявлена дважды`);
    }
    return new HelpCards(cards);
  }

  /** Есть ли карточка с правом: нет — субъект не нужен. */
  guarded(): boolean {
    return this.all.some((card) => card.access !== undefined);
  }

  /**
   * Карточки, открытые субъекту; субъекта нет — без карточек с правом. Правило
   * бросило — карточка закрыта, ошибка — в `broken`: прочие карточки видны.
   */
  visible(
    subject: unknown,
    broken: (error: unknown) => void,
  ): readonly AppHelpCard[] {
    return this.all.filter(({ access }) => {
      if (access === undefined) return true;
      if (subject === undefined) return false;
      try {
        // Субъект — тот же объект, что получает Policy: тип стёрт в Def, как у `AnyRule`.
        return access.evaluate(subject as never, undefined).allowed;
      } catch (error) {
        broken(error);
        return false;
      }
    });
  }

  private static card(
    app: AnyUiAppDef,
    module: string,
    name: string,
    spec: HelpCardSpec,
  ): AppHelpCard {
    const defect = (reason: string): never => {
      throw new Error(
        `HelpCards: модуль ${module}, карточка ${name} — ${reason}`,
      );
    };
    if (spec.label.trim() === '') defect('пустое название');
    if (spec.text.trim() === '') defect('пустой текст');
    const { access, open } = spec;
    const card = {
      key: `${module}.${name}`,
      label: spec.label,
      text: spec.text,
      ...(access === undefined ? {} : { access }),
    };
    if (open === undefined) return card;
    if (open.label.trim() === '') defect('пустая подпись перехода');
    const address = HelpCards.address(open.address, defect);
    const { screen } = address;
    if (!app.stories.some((story) => story.screens.includes(screen))) {
      defect(`экрана ${screen.name} нет в сторис приложения ${app.name}`);
    }
    const doors = app.stories.filter((story) => story.start === screen);
    if (
      access === undefined &&
      doors.length > 0 &&
      doors.every((story) => story.access !== undefined)
    ) {
      defect(
        `ведёт в сторис с access (${doors.map((story) => story.name).join(', ')}), нужен access у карточки`,
      );
    }
    return { ...card, open: { label: open.label, address } };
  }

  /** Адрес перехода; thunk бросил — ошибка с именами модуля и карточки. */
  private static address(
    make: () => Address,
    defect: (reason: string) => never,
  ): Address {
    try {
      return make();
    } catch (error) {
      return defect(`адрес перехода не собран: ${String(error)}`);
    }
  }
}
