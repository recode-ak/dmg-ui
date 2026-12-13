import type { PageRegionName } from 'dmg-ui/web-ui';

/**
 * Идентификаторы разметки для «причины», «подсказки», блока справки и
 * ключи фокуса поля и кнопки строки.
 * Источник — имена Def и область, строк людей нет; уникальны между областями
 * (в «Назначенные мне» и в списке одно и то же `completeSelected`).
 */
export const ControlIds = {
  /** Причина отключённого действия или формы: `reason-<область>-<имя>`. */
  reason: (region: PageRegionName, name: string): string =>
    `reason-${region}-${name}`,

  /** Причина отключённой кнопки строки: `reason-<область>-<действие>-<номер строки>`. */
  rowReason: (region: PageRegionName, action: string, index: number): string =>
    `reason-${region}-${action}-${index}`,

  /**
   * Ключ фокуса кнопки строки (`data-focus-key`): `row:<действие>:<ключ
   * строки>` — как `open:<uuid>`; уникален в области и не переходит к другой
   * строке при сдвиге строк.
   */
  rowFocus: (action: string, key: string): string => `row:${action}:${key}`,

  /** Подсказка поля: `help-<область>-<форма>-<поле>`. */
  help: (region: PageRegionName, form: string, field: string): string =>
    `help-${region}-${form}-${field}`,

  /** Причина недоступного варианта набора: `blocked-<область>-<форма>-<поле>-<номер>`. */
  blocked: (
    region: PageRegionName,
    form: string,
    field: string,
    index: number,
  ): string => `blocked-${region}-${form}-${field}-${index}`,

  /** Подпись поля-группы (`aria-labelledby`): `label-<область>-<форма>-<поле>`. */
  label: (region: PageRegionName, form: string, field: string): string =>
    `label-${region}-${form}-${field}`,

  /** Ключ фокуса поля формы (`data-focus-key`): `field:<форма>:<поле>`; уникален в области. */
  fieldFocus: (form: string, field: string): string => `field:${form}:${field}`,

  /** Ключ фокуса варианта поля: первый — ключ поля, прочие — с номером. */
  choiceFocus: (form: string, field: string, index: number): string =>
    index === 0 ? `field:${form}:${field}` : `field:${form}:${field}:${index}`,

  /** Ключ фокуса чипа шага: `step:<форма>:<поле>`. */
  stepFocus: (form: string, field: string): string => `step:${form}:${field}`,

  /** Блок справки области: `sheet-<область>`. */
  sheet: (region: PageRegionName): string => `sheet-${region}`,
} as const;
