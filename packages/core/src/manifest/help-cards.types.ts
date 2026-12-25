import type { Rule } from 'dmg-core';
import type { Address } from '../address/address';

/**
 * Правило карточки справки: только по субъекту. Правило, которому нужен
 * контекст (`{ task }`), сюда не присвоится — у справки его нет.
 */
export type HelpCardRule = Rule<never, unknown>;

/**
 * Карточка справки — рассказ о части приложения; объявляет UI-модуль в
 * `help`, показывает канал. `text` — обычный текст, строки через `\n`.
 */
export type HelpCardSpec = {
  readonly label: string;
  readonly text: string;
  /**
   * Кому карточка видна — правило Policy домена (тот же объект, что исполняет
   * UC), не копия; нет — всем. Обязательно, если `open` ведёт на старт
   * сторис с `access`.
   */
  readonly access?: HelpCardRule;
  /**
   * Переход к делу: экран любой сторис приложения. Адрес — thunk, как `to`
   * действия: экраны соседних модулей не падают при импорте.
   */
  readonly open?: {
    readonly label: string;
    readonly address: () => Address;
  };
};

/** Карточка в приложении: ключ `<модуль>.<ключ в модуле>`, адрес перехода собран. */
export type AppHelpCard = {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  readonly access?: HelpCardRule;
  readonly open?: { readonly label: string; readonly address: Address };
};
