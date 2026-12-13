import type { PlugShow } from 'dmg-ui';
import { LinkModels } from './link-model';
import type { ScreenControls, SectionModel } from './region-model.types';
import { SECTION_TEXTS } from './view-texts.const';

/**
 * Разделы других модулей в теле экрана — общий кирпич показа вклада на
 * странице: у вклада своих представлений нет, раскладку даёт сервис, этот
 * кирпич — строки и управление по умолчанию. Строки — тексты показа по
 * порядку (список — строками) и варианты «подпись — что будет»
 * (отключённый — с пометкой и причиной: строка не обещает недоступного);
 * кнопки и формы — варианты вклада из управления экрана по имени действия;
 * ссылки — варианты-ссылки с адресом из показа. Объект без состояния (biome
 * `noStaticOnlyClass`).
 * @see plug-sections.test.ts
 */
export const PlugSections = {
  /** Разделы по показам вкладов в порядке показов. */
  of(
    shows: readonly PlugShow[],
    controls: ScreenControls,
  ): readonly SectionModel[] {
    return shows.map((show) => PlugSections.section(show, controls));
  },

  /** Раздел одного показа. */
  section(show: PlugShow, controls: ScreenControls): SectionModel {
    const names = new Set(show.variants.map((variant) => variant.action));
    return {
      plug: show.plug,
      lines: [
        ...Object.values(show.texts).flatMap((text) =>
          typeof text === 'string' ? [text] : text,
        ),
        ...show.variants.map(({ label, effect, disabled }) => {
          if (disabled !== undefined) {
            return `${SECTION_TEXTS.disabledMark} ${label} — ${disabled}`;
          }
          return effect.trim() === '' ? label : `${label} — ${effect}`;
        }),
      ],
      actions: controls.actions.filter((action) => names.has(action.name)),
      forms: controls.forms.filter((form) => names.has(form.name)),
      links: show.variants.flatMap(({ label, link }) =>
        link === undefined ? [] : [LinkModels.of(label, link)],
      ),
    };
  },
} as const;
