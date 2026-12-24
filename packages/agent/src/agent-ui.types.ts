import type { AnyAgentManifest, AskUcDef, EndTalkUcDef } from 'dmg-core/agent';
import type { Address, AnyScreenDef, AnyStoryDef } from 'dmg-ui';

/**
 * Место приложения, куда ведёт ответ агента. `story` и `address` — функции:
 * меню продукта само может вести к агенту, и значения замкнули бы импорт.
 * Адрес — старт сторис с параметрами.
 */
export type AgentPlaceSpec = {
  readonly label: string;
  readonly story: () => AnyStoryDef;
  readonly address: () => Address;
};

/** Ровно места описания агента; без мест — пустой объект. */
export type AgentPlacesOf<P> = [keyof P] extends [never]
  ? Readonly<Record<string, never>>
  : { readonly [K in keyof P]: AgentPlaceSpec };

/**
 * Тексты экрана. Функции получают срок словами пояса человека: `when` — с
 * предлогом, «с 1 января» или «31 декабря после 22:00 по твоему времени»;
 * `after` — «19:05».
 */
export type AgentTexts = {
  readonly invitation: string;
  /** Дневной предел: «завтра» — по поясу пределов. */
  readonly dayLimit: string;
  readonly monthLimit: (when: string) => string;
  readonly failed: string;
  /** Перерыв после третьей неудачи: «через час». */
  readonly paused: string;
  /** Вопрос во время перерыва. */
  readonly pausedAgain: (after: string) => string;
  readonly changed: string;
};

export type AgentUiSpec<M extends AnyAgentManifest> = {
  readonly agent: M;
  readonly places: AgentPlacesOf<M['places']>;
  readonly texts?: Partial<AgentTexts>;
};

/** Имя действия перехода к месту: `to` и ключ места с заглавной. */
export type AgentPlaceActionName = `to${string}`;

type ActionTexts = {
  readonly label: string;
  readonly description: string;
};

/** `hint` — строка справки: кнопки «Спросить» у беседы нет. */
type AskTexts = ActionTexts & { readonly hint: string };

export type AgentActionSpecs = {
  readonly ask: AskTexts & {
    readonly uc: typeof AskUcDef;
    readonly fields: readonly [
      { readonly name: 'text'; readonly meaning: { readonly label: string } },
    ];
  };
  readonly finish: ActionTexts & {
    readonly uc: typeof EndTalkUcDef;
    readonly back: true;
  };
  readonly [place: AgentPlaceActionName]: ActionTexts & {
    readonly to: () => readonly AnyScreenDef[];
  };
};
