import type { PageRowBlock, PageRowButton } from 'dmg-ui/web-ui';
import type { RowBlockModel, RowButtonModel } from './region-model.types';

/**
 * Блоки строк экрана — общий кирпич показа действий строки на странице: из
 * блоков модели формы пакета (`PageFormSet.rows`) — строки и кнопки с готовым
 * входом; отключённая видом — с причиной (строка не обещает недоступного).
 * Действия-жесты примера (`open`) в кнопки не идут, блок из одних жестов не
 * идёт. Подтверждение спрашивает ядро исходом `confirm` — в кнопку оно не
 * идёт. Объект без состояния (biome `noStaticOnlyClass`).
 * @see row-blocks.test.ts
 */
export const RowBlocks = {
  of(
    blocks: readonly PageRowBlock[],
    gestures: readonly string[],
  ): readonly RowBlockModel[] {
    return blocks.flatMap((block) => {
      const rows = block.rows.map((row) =>
        row
          .filter((each) => !gestures.includes(each.action))
          .map((each) => RowBlocks.button(each)),
      );
      return rows.every((row) => row.length === 0)
        ? []
        : [{ list: block.list, rows }];
    });
  },

  /**
   * Кнопка строки: ключ строки — значение единственного поля входа строкой;
   * доступность — как у кнопки действия (`FormSubmitGate` без формы).
   */
  button(page: PageRowButton): RowButtonModel {
    const [value] = Object.values(page.input);
    return {
      action: page.action,
      label: page.label,
      key: String(value),
      input: page.input,
      enabled: page.available,
      ...(page.reason === undefined ? {} : { reason: page.reason }),
    };
  },
} as const;
