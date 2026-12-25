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
    return new HelpCards(
      present.flatMap((module) =>
        Object.entries(module.help).map(([name, spec]) =>
          HelpCards.card(app, module.name, name, spec),
        ),
      ),
    );
  }

  /** Есть ли карточка с правом: нет — субъект не нужен. */
  guarded(): boolean {
    return this.all.some((card) => card.access !== undefined);
  }

  /** Карточки, открытые субъекту; субъекта нет — без карточек с правом. */
  visible(subject: unknown): readonly AppHelpCard[] {
    return this.all.filter(
      ({ access }) =>
        access === undefined ||
        // Субъект — тот же объект, что получает Policy: тип стёрт в Def, как у `AnyRule`.
        (subject !== undefined &&
          access.evaluate(subject as never, undefined).allowed),
    );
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
    const address = open.address();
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
}
