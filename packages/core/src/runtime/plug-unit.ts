import type { TraceJson } from 'dmg-core';
import type * as v from 'valibot';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import { PlugShow } from '../manifest/plug-show';
import { SchemaCheck } from '../schema/schema-check';
import type { ActionContext } from '../screen/action-context.types';
import { CodeDefect } from '../screen/code-defect';
import type { PlugCode } from '../screen/plug-code';
import type {
  ErasedCommand,
  PlugCommandContext,
} from '../screen/plug-code.types';
import { DeclaredReads } from './declared-reads';
import type { UcPort } from './ports.types';
import type { UcCalls } from './uc-calls';

/** Порты загрузки вклада — те же, что у загрузки экрана сервиса. */
type PlugIo = {
  readonly calls: UcCalls;
  readonly ucs: UcPort;
  readonly trace: TraceJson;
};

/**
 * Вклад для исполнителя: Def и код вклада под API без типа вклада. Код
 * сверяется с Def в конструкторе: `command` варианта, которого нет в Def, —
 * бросок с именем. Показ сверяет `given`, данные и `take` со схемами:
 * не по схеме — `CodeDefect` (его превращает в отказ загрузка экрана).
 */
export class PlugUnit {
  readonly def: AnyPlugDef;
  private readonly code: PlugCode<AnyPlugDef, unknown>;
  private readonly commands: ReadonlyMap<string, ErasedCommand>;

  /**
   * `anySubject` — код с субъектом любого типа проекта, как у `ScreenUnit`:
   * субъект приходит из контекста рендера, его тип согласует корень сборки.
   */
  constructor(def: AnyPlugDef, anySubject: PlugCode<AnyPlugDef, never>) {
    this.def = def;
    this.code = anySubject as PlugCode<AnyPlugDef, unknown>;
    // `command` зовёт только этот юнит с входом, собранным по схемам
    // вклада и варианта; по имени-строке TS этой связи не выводит.
    const all = this.code.commands as Readonly<
      Record<string, ErasedCommand | undefined>
    >;
    const commands = new Map<string, ErasedCommand>();
    for (const [name, command] of Object.entries(all)) {
      if (command === undefined) continue;
      if (!Object.hasOwn(def.variants, name)) {
        throw new CodeDefect(
          `Вклад ${def.name}: код вклада задал command варианту ${name}, которого нет в Def`,
        );
      }
      commands.set(name, command);
    }
    this.commands = commands;
  }

  /**
   * Показ вклада по тому, что дал сервис: `given` — по схеме места, загрузка
   * кода через `reads` вклада, данные — по схеме вклада, `take` — по схеме
   * места; дела нет — `undefined`. Не по схеме — бросок `CodeDefect`.
   */
  async show(
    given: unknown,
    io: PlugIo,
    context: ActionContext,
  ): Promise<PlugShow | undefined> {
    const { def } = this;
    const checkedGiven = this.checked(def.socket.given, given, 'given');
    const reads = new DeclaredReads({
      owner: `Вклад ${def.name}`,
      reads: def.reads,
      ...io,
    });
    const loaded = await this.code.load({
      given: checkedGiven,
      read: reads.read,
      context,
    });
    if (loaded === undefined) return undefined;
    const data = this.checked(def.data, loaded.data, 'данные');
    const take = def.socket.take;
    return PlugShow.of(def, {
      given: checkedGiven,
      data,
      ...(take === undefined
        ? {}
        : { take: this.checked(take, loaded.take, 'take') }),
    });
  }

  /** Вход UC варианта: `command` кода по показу, без неё — вход варианта. */
  command(
    variant: string,
    ctx: PlugCommandContext<AnyPlugDef, unknown, unknown>,
  ): unknown {
    const command = this.commands.get(variant);
    return command === undefined ? ctx.input : command(ctx);
  }

  private checked(schema: v.GenericSchema, value: unknown, what: string) {
    const checked = new SchemaCheck(schema).run(value);
    if (!checked.ok) {
      const fields = checked.error.map((issue) => issue.field ?? '—');
      throw new CodeDefect(
        `Вклад ${this.def.name}: ${what} не по схеме (поля: ${fields.join(', ')})`,
      );
    }
    return checked.value;
  }
}
