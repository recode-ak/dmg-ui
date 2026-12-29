import type { TraceJson } from 'dmg-core';
import * as v from 'valibot';
import { Address } from '../address/address';
import type { PlugAction } from '../manifest/plug-action';
import type { AnyPlugDef } from '../manifest/plug-def.types';
import { PlugShow } from '../manifest/plug-show';
import { SchemaCheck } from '../schema/schema-check';
import type { ActionContext, Place } from '../screen/action-context.types';
import type { Availability } from '../screen/availability';
import { CodeDefect } from '../screen/code-defect';
import type { PlugCode } from '../screen/plug-code';
import type {
  ErasedCommand,
  ErasedGo,
  ErasedViewFn,
  PlugCommandContext,
  PlugGoContext,
  PlugViewContext,
} from '../screen/plug-code.types';
import { PlugRefused } from '../screen/plug-refused';
import type { FieldChoices, FieldValues } from '../screen/screen-code.types';
import { DeclaredReads } from './declared-reads';
import { ExampleCheck } from './example-check';
import type { UcPort } from './ports.types';
import { READ_ONLY_TEXT } from './screen-runtime.const';
import type { UcCalls } from './uc-calls';

/** Вклад спрошен экраном с `given` — до его чтения. */
export type WatchPlug = (plug: AnyPlugDef, given: unknown) => void;

/** Порты загрузки вклада — те же, что у загрузки экрана сервиса. */
type PlugIo = {
  readonly calls: UcCalls;
  readonly ucs: UcPort;
  readonly trace: TraceJson;
  /** Подписать вклад на перечитывание экрана; у уведомления нет. */
  readonly watch?: WatchPlug;
};

/** Сверенное загрузкой вклада: `given`, данные и `take` (у места с `take`). */
type LoadedParts = {
  readonly given: unknown;
  readonly data: unknown;
  readonly take?: unknown;
};

/** Хозяин места в загрузке вклада: экран с контекстом или уведомление без него. */
type PlugHostPart =
  | { readonly host: 'screen'; readonly context: ActionContext }
  | { readonly host: 'notification'; readonly place?: Place };

/** Карта кода вклада по именам вариантов без типа вклада. */
type ErasedMap<F> = Readonly<Record<string, F | undefined>>;

/**
 * Что решает о показе вариантов не код вклада: «только чтение» вида
 * отключает решения, `cuts` — вариант, отрезанный составом приложения UI
 * (`AppReach.cuts`), — скрывает.
 */
export type PlugShowFlags = {
  readonly readOnly: boolean;
  readonly cuts: (action: PlugAction) => boolean;
};

/** Показ без приложения и не «только чтение»: ничего не отключено и не отрезано. */
export const OPEN_SHOW: PlugShowFlags = {
  readOnly: false,
  cuts: () => false,
};

/** Варианты значений и начальные значения полей варианта по показу. */
export type PlugFieldValues = {
  readonly choices: FieldChoices;
  readonly defaults: FieldValues;
};

/**
 * Вклад для исполнителя: Def и код вклада под API без типа вклада. Код
 * сверяется с Def в конструкторе: запись карты кода варианту, которого нет
 * в Def, `command` не решению, `go` не переходу и переход без `go` — бросок
 * с именем. Показ сверяет `given`, данные и `take` со схемами: не по схеме —
 * `CodeDefect` (его превращает в отказ загрузка экрана).
 */
export class PlugUnit {
  readonly def: AnyPlugDef;
  private readonly code: PlugCode<AnyPlugDef, unknown>;
  private readonly commands: ReadonlyMap<string, ErasedCommand>;
  private readonly goes: ReadonlyMap<string, ErasedGo>;
  private readonly answers: ErasedMap<ErasedViewFn<Availability>>;
  private readonly choices: ErasedMap<ErasedViewFn<FieldChoices>>;
  private readonly defaults: ErasedMap<ErasedViewFn<FieldValues>>;

  /**
   * `anySubject` — код с субъектом любого типа проекта, как у `ScreenUnit`:
   * субъект приходит из контекста рендера, его тип согласует корень сборки.
   */
  constructor(def: AnyPlugDef, anySubject: PlugCode<AnyPlugDef, never>) {
    this.def = def;
    this.code = anySubject as PlugCode<AnyPlugDef, unknown>;
    // Карты кода зовёт только этот юнит со входом, собранным по схемам
    // вклада и варианта; по имени-строке TS этой связи не выводит.
    const code = this.code as {
      readonly commands: ErasedMap<ErasedCommand>;
      readonly go: ErasedMap<ErasedGo>;
      readonly availability: ErasedMap<ErasedViewFn<Availability>>;
      readonly choices: ErasedMap<ErasedViewFn<FieldChoices>>;
      readonly defaults: ErasedMap<ErasedViewFn<FieldValues>>;
    };
    this.commands = this.checked('command', code.commands, 'press');
    this.goes = this.checked('go', code.go, 'go');
    for (const action of Object.values<PlugAction>(def.variants)) {
      if (action.kind === 'go' && !this.goes.has(action.variant)) {
        throw new CodeDefect(
          `Вклад ${def.name}: код вклада не задал go варианту-переходу ${action.variant}`,
        );
      }
    }
    this.checked('availability', code.availability);
    this.checked('choices', code.choices);
    this.checked('defaults', code.defaults);
    this.answers = code.availability;
    this.choices = code.choices;
    this.defaults = code.defaults;
  }

  /**
   * Показ вклада по тому, что дал сервис: `given` — по схеме места, загрузка
   * кода через `reads` вклада, данные — по схеме вклада, `take` — по схеме
   * места; дела нет — `undefined`. Не по схеме — бросок `CodeDefect`.
   * Вариант, отрезанный составом приложения (`flags.cuts`), скрыт: код
   * вклада о нём не спрашивают.
   */
  async show(
    given: unknown,
    io: PlugIo,
    context: ActionContext,
    flags: PlugShowFlags = OPEN_SHOW,
  ): Promise<PlugShow | undefined> {
    const loaded = await this.loaded(given, io, { host: 'screen', context });
    if (loaded === undefined) return undefined;
    const ctx = { data: loaded.data, given: loaded.given, context };
    return PlugShow.of(this.def, loaded, (action) =>
      flags.cuts(action)
        ? { kind: 'hidden' }
        : this.availability(action, ctx, flags.readOnly),
    );
  }

  /**
   * Показ вклада в уведомлении: загрузка и сверки — как у `show`, но без
   * вариантов (действия уведомления — свои, D-UI-147) и без субъекта;
   * `place` — место человека-получателя, у уведомления в место его нет (R-69).
   */
  async notice(
    given: unknown,
    io: PlugIo,
    place?: Place,
  ): Promise<PlugShow | undefined> {
    const loaded = await this.loaded(given, io, {
      host: 'notification',
      ...(place === undefined ? {} : { place }),
    });
    return loaded === undefined
      ? undefined
      : PlugShow.of(this.def, loaded, () => ({ kind: 'hidden' }));
  }

  /**
   * Показ вклада по именованному примеру Def (D-UI-205) — для превью
   * хозяина: части примера сверены со схемами (`given`, `take` — места,
   * `data` — вклада), `load` кода не зовётся; варианты — по доступности
   * кода вклада и «только чтению», как у `show`. Нет примера, часть не по
   * схеме (у места без `take` — заданный `take`), бросок кода доступности — `CodeDefect`
   * с вкладом и примером.
   */
  sample(name: string, context: ActionContext, readOnly: boolean): PlugShow {
    const { def } = this;
    const { where, parts } = this.exampleParts(name);
    const ctx = { data: parts.data, given: parts.given, context };
    return PlugShow.of(def, parts, (action) => {
      try {
        return this.availability(action, ctx, readOnly);
      } catch (error) {
        throw new CodeDefect(
          `Вклад ${def.name}, ${where}: ${CodeDefect.textOf(error, `availability ${action.variant}`)}`,
          { cause: error },
        );
      }
    });
  }

  /**
   * Показ вклада по примеру для превью уведомления-хозяина: части — как у
   * `sample`, вариантов нет (как у `notice`), код вклада не зовётся.
   */
  noticeSample(name: string): PlugShow {
    return PlugShow.of(this.def, this.exampleParts(name).parts, () => ({
      kind: 'hidden',
    }));
  }

  /** Части именованного примера, сверенные со схемами вклада и места. */
  private exampleParts(name: string) {
    const { def } = this;
    const check = new ExampleCheck(`Вклад ${def.name}`);
    const example = check.find(def.examples, name);
    const where = `пример ${name}`;
    const given = check.value(
      def.socket.given,
      example.given,
      `${where}: given`,
    );
    const data = check.value(def.data, example.data, `${where}: data`);
    // У места без `take` пример его не задаёт — как в UI-20.
    const take = check.value(
      def.socket.take ?? v.undefined(),
      example.take,
      `${where}: take`,
    );
    const parts = {
      given,
      data,
      ...(def.socket.take === undefined ? {} : { take }),
    };
    return { where, parts };
  }

  /**
   * Загрузка кода вклада и сверка `given`, данных и `take` со схемами;
   * отказ чтения — бросок `PlugRefused` (D-UI-247).
   */
  private async loaded(
    given: unknown,
    io: PlugIo,
    host: PlugHostPart,
  ): Promise<LoadedParts | undefined> {
    const { def } = this;
    const checkedGiven = this.checkedValue(def.socket.given, given, 'given');
    // До чтения: событие посреди него даст ещё одно.
    if (def.refresh.length > 0) io.watch?.(def, given);
    const reads = new DeclaredReads({
      owner: `Вклад ${def.name}`,
      reads: def.reads,
      ...io,
    });
    const loaded = await this.code.load({
      ...host,
      given: checkedGiven,
      read: reads.read,
    });
    if (loaded === undefined) return undefined;
    if ('error' in loaded) throw new PlugRefused(def.name, loaded.error);
    const data = this.checkedValue(def.data, loaded.data, 'данные');
    const take = def.socket.take;
    return {
      given: checkedGiven,
      data,
      ...(take === undefined
        ? {}
        : { take: this.checkedValue(take, loaded.take, 'take') }),
    };
  }

  /**
   * Ответ о варианте по показу: «только чтение» отключает решение текстом
   * ядра (функция не зовётся), иначе — ответ кода вклада; нет записи —
   * доступно. Одна точка для показа, вида и исполнителя.
   */
  availability(
    action: PlugAction,
    ctx: PlugViewContext<AnyPlugDef, unknown>,
    readOnly: boolean,
  ): Availability {
    if (readOnly && action.uc !== undefined) {
      return { kind: 'disabled', text: READ_ONLY_TEXT };
    }
    return this.answers[action.variant]?.(ctx) ?? { kind: 'available' };
  }

  /** Варианты значений и начальные значения полей варианта по показу; нет записи — пусто. */
  fieldValues(
    variant: string,
    ctx: PlugViewContext<AnyPlugDef, unknown>,
  ): PlugFieldValues {
    return {
      choices: this.choices[variant]?.(ctx) ?? {},
      defaults: this.defaults[variant]?.(ctx) ?? {},
    };
  }

  /** Адрес варианта-перехода от кода вклада; не адрес — бросок `CodeDefect`. */
  go(
    variant: string,
    ctx: PlugGoContext<AnyPlugDef, unknown, unknown>,
  ): Address {
    const address = this.goes.get(variant)?.(ctx);
    if (!(address instanceof Address)) {
      throw new CodeDefect(
        `Вклад ${this.def.name}: go варианта ${variant} вернул не адрес`,
      );
    }
    return address;
  }

  /** Вход UC варианта: `command` кода по показу, без неё — вход варианта. */
  command(
    variant: string,
    ctx: PlugCommandContext<AnyPlugDef, unknown, unknown>,
  ): unknown {
    const command = this.commands.get(variant);
    return command === undefined ? ctx.input : command(ctx);
  }

  /**
   * Записи карты кода `what`: вариант — из Def и, если задан `kind`, этого
   * вида; иначе бросок `CodeDefect` с именами вклада и варианта.
   */
  private checked<F>(
    what: string,
    map: ErasedMap<F>,
    kind?: PlugAction['kind'],
  ): ReadonlyMap<string, F> {
    const found = new Map<string, F>();
    for (const [name, fn] of Object.entries(map)) {
      if (fn === undefined) continue;
      const action = Object.hasOwn(this.def.variants, name)
        ? this.def.variants[name]
        : undefined;
      if (action === undefined) {
        throw new CodeDefect(
          `Вклад ${this.def.name}: код вклада задал ${what} варианту ${name}, которого нет в Def`,
        );
      }
      if (kind !== undefined && action.kind !== kind) {
        throw new CodeDefect(
          `Вклад ${this.def.name}: код вклада задал ${what} варианту ${name} вида ${action.kind}`,
        );
      }
      found.set(name, fn);
    }
    return found;
  }

  private checkedValue(schema: v.GenericSchema, value: unknown, what: string) {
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
