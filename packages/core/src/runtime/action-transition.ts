import { Address } from '../address/address';
import type { AddressCodec } from '../address/address-codec';
import { DeclaredNote } from '../manifest/declared-note';
import { DefText } from '../manifest/def-text';
import { PlugAction } from '../manifest/plug-action';
import type { ScreenAction } from '../manifest/screen-action';
import { SchemaCheck } from '../schema/schema-check';
import { CodeDefect } from '../screen/code-defect';
import type { Transition } from '../screen/transition.types';
import type { ActionEnd } from './action-run.types';
import type { ActionOutcome, Refusal } from './outcome.types';
import type { AnyScreenUnit, ScreenFrame } from './screen-unit.types';

/**
 * Сверка перехода, который вернул код действия, по манифесту экрана — одно
 * место для исполнителя (`ActionRun`) и пробы дверей превью
 * (`ScreenPreview`, DISC-UI-47): адрес из `to` или свой экран, заметка
 * своего экрана или вклада этого действия, выход из `exits` с данными по
 * схеме. Необъявленное — бросок `CodeDefect` с `where` в начале текста.
 */
export class ActionTransition {
  constructor(
    private readonly unit: AnyScreenUnit,
    private readonly codec: AddressCodec,
    private readonly where: string,
  ) {}

  /**
   * Конец действия по переходу; необъявленное — бросок. `caught` — отказ, по
   * которому код увёл сюда: едет в исходе.
   */
  settle(
    action: ScreenAction,
    frame: ScreenFrame,
    transition: Transition,
    caught?: Refusal,
  ): ActionEnd {
    const marked = caught === undefined ? {} : { caught };
    if (transition instanceof Address) {
      return this.moved(action, frame, transition, undefined, marked);
    }
    if (
      typeof transition === 'object' &&
      transition !== null &&
      'to' in transition
    ) {
      const { to, note } = transition as { to: unknown; note: unknown };
      if (!(to instanceof Address)) {
        throw new CodeDefect(
          `${this.where}: to перехода с заметкой — не адрес`,
        );
      }
      return this.moved(action, frame, to, this.noteText(action, note), marked);
    }
    return ActionTransition.end({ ...this.exited(transition), ...marked });
  }

  /**
   * Переход по адресу: свой экран с равными параметрами — «перечитать на
   * месте», иначе `moved`; экран вне `to` — бросок. `note` — готовый текст
   * заметки экрана (D-UI-175).
   */
  private moved(
    action: ScreenAction,
    frame: ScreenFrame,
    address: Address,
    note: string | undefined,
    marked: { readonly caught?: Refusal },
  ): ActionEnd {
    const told = { ...(note === undefined ? {} : { note }), ...marked };
    const target = address.screen;
    if (target === this.unit.def) {
      // Параметры обеих сторон — выход одной схемы `params`: порядок
      // ключей один, сравнение через JSON корректно.
      const same =
        JSON.stringify(address.params) === JSON.stringify(frame.params);
      if (same) return { kind: 'stay', ...told };
    } else if (!action.targets().includes(target)) {
      throw new CodeDefect(
        `${this.where}: переход на экран ${target.name} вне to`,
      );
    }
    return ActionTransition.end({
      kind: 'moved',
      address: this.codec.encode(address),
      ...told,
    });
  }

  /**
   * Текст заметки перехода — одно место сверки источника (D-UI-175):
   * объявивший — свой экран (имя — из `notes`, данные — по схеме заметки)
   * или вклад этого действия-варианта (`plugNoteText`); подпись с
   * подстановками, пустая — без заметки.
   */
  private noteText(action: ScreenAction, value: unknown): string | undefined {
    const { where } = this;
    if (typeof value === 'object' && value !== null && 'plug' in value) {
      return this.plugNoteText(action, value);
    }
    return DeclaredNote.textOf(
      value,
      {
        key: 'screen',
        def: this.unit.def,
        notes: this.unit.def.notes,
        of: 'экрана',
        what: 'заметка перехода',
      },
      where,
    );
  }

  /**
   * Текст заметки вклада: вклад и вариант — этого действия, исход — `done`
   * или код из `catches` варианта; текст варианта с подстановками из данных
   * показа, нет текста или пустой — без заметки.
   */
  private plugNoteText(
    action: ScreenAction,
    value: { readonly plug: unknown },
  ): string | undefined {
    const { where } = this;
    if (
      !(action instanceof PlugAction) ||
      value.plug !== action.plug ||
      !('variant' in value) ||
      value.variant !== action.variant
    ) {
      throw new CodeDefect(`${where}: заметка не своего вклада`);
    }
    const outcome = 'outcome' in value ? value.outcome : undefined;
    if (typeof outcome !== 'string') {
      throw new CodeDefect(`${where}: исход заметки вклада не строка`);
    }
    const text = action.noteOf(outcome);
    if (text === undefined) return undefined;
    const filled = DefText.fill(text, 'data' in value ? value.data : undefined);
    return filled.trim() === '' ? undefined : filled;
  }

  /** Выход своего экрана с данными по схеме выхода. */
  private exited(
    value: unknown,
  ): Extract<ActionOutcome, { readonly kind: 'exited' }> {
    const { where } = this;
    if (typeof value !== 'object' || value === null || !('exit' in value)) {
      throw new CodeDefect(`${where}: переход — не адрес и не выход`);
    }
    const { exit } = value;
    const exits = this.unit.def.exits;
    if (typeof exit !== 'string') {
      throw new CodeDefect(`${where}: имя выхода не строка`);
    }
    if (!Object.hasOwn(exits, exit)) {
      throw new CodeDefect(`${where}: выход ${exit} не из exits экрана`);
    }
    const data = 'data' in value ? value.data : undefined;
    const schema = exits[exit]?.data;
    if (schema !== undefined && !new SchemaCheck(schema).run(data).ok) {
      throw new CodeDefect(`${where}: данные выхода ${exit} не по схеме`);
    }
    return data === undefined
      ? { kind: 'exited', exit }
      : { kind: 'exited', exit, data };
  }

  private static end(outcome: ActionOutcome): ActionEnd {
    return { kind: 'outcome', outcome };
  }
}
