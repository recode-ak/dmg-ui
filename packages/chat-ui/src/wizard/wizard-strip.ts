import type { RouteStep } from 'dmg-ui';
import {
  STRIP_COUNTERS,
  STRIP_ELLIPSIS,
  STRIP_GRAPH_WIDTH,
  STRIP_ICON_WIDTH,
  STRIP_ICONS,
  STRIP_LABEL_LIMIT,
  STRIP_SEPARATOR,
  STRIP_SUMMARY,
  STRIP_WIDE,
} from './wizard.const';
import type { WizardCursor } from './wizard.types';

/**
 * Полоса шагов мастера — первая строка сообщения шага: значки и подписи
 * видимых полей, последним — «Итог». Целиком не влезла — окно вокруг
 * курсора: следующий справа, предыдущий слева, пока строка со счётчиками
 * скрытых полей укладывается в бюджет. Ширина считается в столбцах: значок —
 * два, прочая графема — один. У одного видимого поля полосы нет.
 * @see wizard-strip.test.ts
 */
export class WizardStrip {
  private static readonly segmenter = new Intl.Segmenter(undefined, {
    granularity: 'grapheme',
  });

  private constructor(
    private readonly steps: readonly RouteStep[],
    private readonly cursor: WizardCursor,
    private readonly budget: number,
  ) {}

  /**
   * Полоса по шагам маршрута и курсору; `budget` — сколько столбцов
   * помещается. `undefined` — видимое поле одно, полосы нет.
   */
  static of(
    steps: readonly RouteStep[],
    cursor: WizardCursor,
    budget: number,
  ): string | undefined {
    return new WizardStrip(steps, cursor, budget).render();
  }

  /** Строка полосы: целиком, если влезла, иначе окно вокруг курсора. */
  private render(): string | undefined {
    if (this.steps.length < 2) return undefined;
    const texts = this.elements();
    const full = this.line(texts, 0, this.steps.length);
    if (WizardStrip.columns(full) <= this.budget) return full;
    return this.window(texts, this.cursorAt());
  }

  /** Окно вокруг курсора: справа и слева попеременно, сторона закрывается навсегда. */
  private window(texts: readonly string[], at: number): string {
    let start = at;
    let end = at;
    let rightOpen = true;
    let leftOpen = true;
    let side: 'right' | 'left' = 'right';
    while (rightOpen || leftOpen) {
      if (side === 'right') {
        side = 'left';
        if (!rightOpen) continue;
        const next = end + 1;
        if (next >= texts.length) {
          rightOpen = false;
          continue;
        }
        const line = this.line(texts, start, next);
        if (WizardStrip.columns(line) <= this.budget) end = next;
        else rightOpen = false;
        continue;
      }
      side = 'right';
      if (!leftOpen) continue;
      const previous = start - 1;
      if (previous < 0) {
        leftOpen = false;
        continue;
      }
      const line = this.line(texts, previous, end);
      if (WizardStrip.columns(line) <= this.budget) start = previous;
      else leftOpen = false;
    }
    return this.line(texts, start, end);
  }

  /**
   * Строка окна `start…end` со счётчиками скрытых полей: «Итог» в счёт не
   * входит и своего счётчика не даёт.
   */
  private line(texts: readonly string[], start: number, end: number): string {
    const hiddenLeft = start;
    const hiddenRight =
      end < this.steps.length ? this.steps.length - 1 - end : 0;
    const left =
      hiddenLeft === 0
        ? ''
        : STRIP_COUNTERS.left(hiddenLeft, this.warned(0, start));
    const right =
      hiddenRight === 0
        ? ''
        : STRIP_COUNTERS.right(
            hiddenRight,
            this.warned(end + 1, this.steps.length),
          );
    return `${left}${texts.slice(start, end + 1).join(STRIP_SEPARATOR)}${right}`;
  }

  /** Среди шагов `from…to` есть замечание. */
  private warned(from: number, to: number): boolean {
    return this.steps.slice(from, to).some((step) => step.state === 'issue');
  }

  /** Элементы полосы: шаги маршрута и «Итог» последним. */
  private elements(): readonly string[] {
    const name = this.cursor.kind === 'field' ? this.cursor.name : undefined;
    return [
      ...this.steps.map(
        (step) =>
          `${WizardStrip.icon(step, name)} ${WizardStrip.label(step.label)}`,
      ),
      this.cursor.kind === 'summary'
        ? `${STRIP_ICONS.cursor} ${STRIP_SUMMARY}`
        : STRIP_SUMMARY,
    ];
  }

  /** Значок шага: замечание важнее курсора, курсор — изменений и заполненности. */
  private static icon(step: RouteStep, cursor: string | undefined): string {
    if (step.state === 'issue') return STRIP_ICONS.issue;
    if (step.name === cursor) return STRIP_ICONS.cursor;
    if (step.changed) return STRIP_ICONS.changed;
    return step.state === 'filled' ? STRIP_ICONS.filled : STRIP_ICONS.empty;
  }

  /** Подпись шага: до 12 графем, длиннее — 11 и «…». */
  private static label(text: string): string {
    const graphemes = WizardStrip.graphemes(text);
    if (graphemes.length <= STRIP_LABEL_LIMIT) return text;
    return `${graphemes
      .slice(0, STRIP_LABEL_LIMIT - 1)
      .join('')}${STRIP_ELLIPSIS}`;
  }

  /** Ширина строки в столбцах: значки — по два, прочие графемы — по одному. */
  private static columns(text: string): number {
    return WizardStrip.graphemes(text).reduce(
      (sum, grapheme) =>
        sum +
        (STRIP_WIDE.some((icon) => icon === grapheme)
          ? STRIP_ICON_WIDTH
          : STRIP_GRAPH_WIDTH),
      0,
    );
  }

  /** Графемы строки — единица обрезки подписи и счёта столбцов. */
  private static graphemes(text: string): readonly string[] {
    return [...WizardStrip.segmenter.segment(text)].map(
      ({ segment }) => segment,
    );
  }

  /** Положение курсора среди элементов: поле по имени, иначе «Итог». */
  private cursorAt(): number {
    const name = this.cursorName();
    if (name === undefined) return this.steps.length;
    const index = this.steps.findIndex((step) => step.name === name);
    return index === -1 ? this.steps.length : index;
  }

  /** Имя поля курсора; у итога поля нет. */
  private cursorName(): string | undefined {
    return this.cursor.kind === 'field' ? this.cursor.name : undefined;
  }
}
