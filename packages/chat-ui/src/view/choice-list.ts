import type { ActionView, RowCell, RowChoice } from 'dmg-ui';
import { CHOICE_MARKS, CHOICE_ROW } from './view.const';
import type { ChoiceShow, ViewOption } from './view.types';

/** Вариант строки действия выбора. */
type RowOption = Extract<ViewOption, { kind: 'row' }>;

/**
 * Показ строк одного действия выбора (D-UI-159) по смыслу из вида и записи
 * представления. Без записи — кнопки с подписью, отмеченная — «✅ » перед
 * ней. Номерами — номер на кнопке с меткой отмеченной («3•», «3✓»), ряды
 * номеров поровну не шире `CHOICE_ROW`, а блок списка «`N. строка`» — для
 * текста (у отмеченной «(•)»/«[x]», у прочих «( )»/«[ ]», когда отметка
 * задана). Номер строки — её место в списке, с единицы. В паре действий
 * строки (`paired`) номер у двух действий неразличим — номер идёт с подписью
 * действия; блок списка один, текст строк — по первому действию пары
 * (`lines(first)`), отметка — по действию, показанному номерами.
 * @see screen-composer-choices.test.ts
 */
export class ChoiceList {
  private readonly rows: readonly RowChoice[];
  private readonly many: boolean;

  constructor(
    private readonly action: ActionView,
    private readonly show: ChoiceShow | undefined,
  ) {
    this.rows = action.rows ?? [];
    this.many = action.many === true;
  }

  /** Строки номерами: текст — блоком списка, набранный номер — нажатие. */
  numbered(): boolean {
    return this.show === 'numbers' && this.rows.length > 0;
  }

  /** Варианты строк по порядку списка. */
  options(): readonly RowOption[] {
    const numbered = this.numbered();
    const width = Math.ceil(
      this.rows.length / Math.ceil(this.rows.length / CHOICE_ROW),
    );
    return this.rows.map((row, index) => {
      const option: RowOption = {
        kind: 'row',
        name: this.action.name,
        value: row.value,
        label: numbered ? this.number(row, index) : this.labeled(row),
      };
      if (!numbered) return option;
      const block = Math.floor(index / width);
      return { ...option, row: `${this.action.name}#${block + 1}` };
    });
  }

  /**
   * Вариант ячейки `cell` строки `index` в паре действий строки: ряд — `row`;
   * номерами — «`<подпись действия> <номер>`» (`label` — из Def), без
   * номеров — подпись строки, как у `options`.
   */
  paired(cell: RowCell, index: number, row: string, label: string): RowOption {
    return {
      kind: 'row',
      name: this.action.name,
      value: cell.value,
      label: this.numbered()
        ? `${label} ${this.number(cell, index)}`
        : this.labeled(cell),
      row,
    };
  }

  /**
   * Блок списка строками «`N. [метка] строка`»; строк нет — пусто. Метка —
   * по этому действию, текст строки (`line`, иначе подпись) — по `first`:
   * у пары действий строки — по первому действию пары.
   */
  lines(first: ChoiceList = this): string {
    return this.rows
      .map((row, index) => {
        const mark = this.lineMark(row);
        const source = first.rows[index] ?? row;
        const text = source.line ?? source.label;
        return `${index + 1}. ${mark === undefined ? '' : `${mark} `}${text}`;
      })
      .join('\n');
  }

  /** Строка под номером `number` (с единицы); нет такой — `undefined`. */
  at(number: number): RowChoice | undefined {
    if (!Number.isInteger(number) || number < 1) return undefined;
    return this.rows[number - 1];
  }

  private number(row: RowChoice, index: number): string {
    const mark =
      row.chosen === true ? CHOICE_MARKS[this.many ? 'many' : 'one'] : '';
    return `${index + 1}${mark}`;
  }

  private labeled(row: RowChoice): string {
    return row.chosen === true
      ? `${CHOICE_MARKS.chosen} ${row.label}`
      : row.label;
  }

  private lineMark(row: RowChoice): string | undefined {
    if (row.chosen === undefined) return undefined;
    const marks = this.many ? CHOICE_MARKS.lineMany : CHOICE_MARKS.lineOne;
    return row.chosen ? marks.on : marks.off;
  }
}
