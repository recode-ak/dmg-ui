import { type AnyErrorDef, Def, type DefSchemas, toJsonSchema } from 'dmg-core';
import * as v from 'valibot';
import { Address } from '../address/address';
import { SchemaCheck } from '../schema/schema-check';
import { DataPath } from './data-path';
import { RefreshOn } from './refresh-on';
import { ScreenAction } from './screen-action';
import type {
  CatchSpec,
  NormalizedNote,
  NormalizedScreen,
  NormalizedScreenSocket,
  ParamsSchemaOf,
  ScreenActions,
  ScreenExampleSpec,
  ScreenExits,
  ScreenLocals,
  ScreenNotes,
  ScreenSocketSpec,
  ScreenSpec,
  StateSchemaOf,
} from './screen-def.types';
import { ScreenExit } from './screen-exit';
import { ScreenLocal } from './screen-local';
import { ScreenNote } from './screen-note';

export type {
  ActionSpec,
  AnyScreenDef,
  CatchFieldSpec,
  CatchSpec,
  DataOf,
  EmptyParams,
  ExitSpec,
  HintText,
  InputSchema,
  InputSchemaOf,
  ItemTexts,
  LinkOf,
  LocalSpec,
  NormalizedAction,
  NormalizedExit,
  NormalizedLocal,
  NormalizedNote,
  NormalizedRefresh,
  NormalizedScreen,
  NormalizedScreenSocket,
  NoteSpec,
  ParamsOf,
  ParamsSchemaOf,
  RefreshSpec,
  RowSpec,
  ScreenActions,
  ScreenExampleSpec,
  ScreenExits,
  ScreenLocals,
  ScreenNotes,
  ScreenSocketSpec,
  ScreenSpec,
  StateOf,
  StateSchemaOf,
  StrictSchema,
  UcOf,
} from './screen-def.types';

/**
 * Манифест экрана: параметры адреса, загрузка, состояние, действия, выходы,
 * заметки и перечитывание. Статичен и читается без кода экрана; код —
 * наследник `ScreenCode`. Генерик по спеке, как `UseCaseDef`.
 */
export class ScreenDef<const S extends ScreenSpec = ScreenSpec> extends Def<
  S['name']
> {
  readonly dmg = 'screen';
  readonly hint: string | undefined;
  readonly params: ParamsSchemaOf<S>;
  readonly reads: S['reads'];
  readonly data: S['data'];
  readonly state: StateSchemaOf<S>;
  readonly actions: ScreenActions<S>;
  readonly locals: ScreenLocals<S>;
  readonly primary: string | undefined;
  readonly exits: ScreenExits<S>;
  /** Заметки действий экрана (D-UI-175). */
  readonly notes: ScreenNotes<S>;
  readonly refresh: readonly RefreshOn[];
  readonly catches: readonly AnyErrorDef[];
  /** Код ошибки → поле входа действия, к которому ложится отказ. */
  readonly catchFields: Readonly<Record<string, string>>;
  /** Места вкладов других модулей; вклады собирает набор. */
  readonly sockets: readonly ScreenSocketSpec[];
  readonly examples: Readonly<Record<string, ScreenExampleSpec>>;

  constructor(spec: S) {
    super(spec);
    this.hint = spec.hint;
    // Ветки условных `ParamsSchemaOf`/`StateSchemaOf` выбирает наличие ключа
    // в спеке — ровно то, что проверяет `??`; TS этой связи не видит.
    this.params = (spec.params ?? v.strictObject({})) as ParamsSchemaOf<S>;
    this.reads = spec.reads;
    this.data = spec.data;
    this.state = spec.state as StateSchemaOf<S>;
    this.actions = ScreenDef.group(
      spec.actions,
      (name, a) => new ScreenAction(name, a, spec.name),
    ) as ScreenActions<S>;
    this.locals = ScreenDef.group(
      spec.locals,
      (name, l) => new ScreenLocal(name, l),
    ) as ScreenLocals<S>;
    this.primary = spec.primary;
    this.exits = ScreenDef.group(
      spec.exits,
      (name, e) => new ScreenExit(this, name, e),
    ) as ScreenExits<S>;
    this.notes = ScreenDef.group(
      spec.notes,
      (name, n) => new ScreenNote(this, name, n),
    ) as ScreenNotes<S>;
    this.refresh = (spec.refresh ?? []).map((r) => new RefreshOn(r));
    const catches = ScreenDef.catchesOf(spec.catches, spec.name);
    this.catches = catches.codes;
    this.catchFields = catches.fields;
    this.sockets = ScreenDef.socketsOf(spec.sockets, spec.name);
    this.examples = spec.examples ?? {};
  }

  static define<const S extends ScreenSpec>(spec: S): ScreenDef<S> {
    return new ScreenDef<S>(spec);
  }

  /**
   * Коды `catches` и привязки к полям; код, объявленный дважды, — ошибка
   * автора манифеста (бросок): один отказ не может лечь на два поля.
   */
  private static catchesOf(
    specs: readonly CatchSpec[] | undefined,
    screen: string,
  ): {
    readonly codes: readonly AnyErrorDef[];
    readonly fields: Readonly<Record<string, string>>;
  } {
    const codes: AnyErrorDef[] = [];
    const fields: Record<string, string> = {};
    const seen = new Set<string>();
    for (const spec of specs ?? []) {
      const error = 'error' in spec ? spec.error : spec;
      if (seen.has(error.code)) {
        throw new Error(
          `Экран ${screen}: ошибка ${error.code} объявлена в catches дважды`,
        );
      }
      seen.add(error.code);
      codes.push(error);
      if ('error' in spec) fields[error.code] = spec.field;
    }
    return { codes, fields };
  }

  /**
   * Места экрана; путь пустой или с пустым шагом, одно место дважды —
   * бросок с именами.
   */
  private static socketsOf(
    specs: readonly ScreenSocketSpec[] | undefined,
    screen: string,
  ): readonly ScreenSocketSpec[] {
    const seen = new Set<string>();
    for (const { socket, at } of specs ?? []) {
      if (seen.has(socket.name)) {
        throw new Error(`Экран ${screen}: место ${socket.name} дважды`);
      }
      seen.add(socket.name);
      if (DataPath.malformed(at)) {
        throw new Error(
          `Экран ${screen}, место ${socket.name}: путь «${at}» пустой или с пустым шагом`,
        );
      }
    }
    return specs ?? [];
  }

  /**
   * Группа элементов экрана с именами из ключей спеки, как у
   * `EventDef.define`. Ключи и типы группы задаёт поле класса: сборка через
   * `Object.entries` в mapped type не выражается без утверждения.
   */
  private static group<T, R>(
    specs: Readonly<Record<string, T>> | undefined,
    make: (name: string, spec: T) => R,
  ): Readonly<Record<string, R>> {
    const out: Record<string, R> = {};
    for (const [name, spec] of Object.entries(specs ?? {})) {
      out[name] = make(name, spec);
    }
    return out;
  }

  /** Заметки в нормализованной форме; без заметок ключа нет (D-UI-175). */
  private static notesOf(notes: Readonly<Record<string, ScreenNote>>): {
    readonly notes?: readonly NormalizedNote[];
  } {
    const list = Object.values(notes);
    return list.length === 0 ? {} : { notes: list.map((n) => n.normalize()) };
  }

  /**
   * Адрес экземпляра экрана. Параметры не по схеме — ошибка программиста,
   * бросок; отказ на внешние данные даёт `AddressCodec.decode`.
   */
  at(params: v.InferInput<ParamsSchemaOf<S>>): Address<this> {
    const parsed = v.safeParse(this.params, params);
    if (!parsed.success) {
      throw new Error(
        `Экран ${this.name}: параметры адреса не по схеме — ${SchemaCheck.summary(this.params, parsed.issues)}`,
      );
    }
    return new Address(this, parsed.output);
  }

  override schemas(): DefSchemas {
    const out: (readonly [string, v.GenericSchema])[] = [
      ['params', this.params],
      ['data', this.data],
    ];
    if (this.state !== undefined) out.push(['state', this.state]);
    for (const a of Object.values<ScreenAction>(this.actions)) {
      if (a.input !== undefined) out.push([`action.${a.name}.input`, a.input]);
    }
    for (const l of Object.values<ScreenLocal>(this.locals)) {
      if (l.input !== undefined) out.push([`local.${l.name}.input`, l.input]);
    }
    for (const e of Object.values<ScreenExit>(this.exits)) {
      if (e.data !== undefined) out.push([`exit.${e.name}.data`, e.data]);
    }
    for (const n of Object.values<ScreenNote>(this.notes)) {
      if (n.data !== undefined) out.push([`note.${n.name}.data`, n.data]);
    }
    return out;
  }

  normalize(): NormalizedScreen {
    return {
      dmg: this.dmg,
      ...this.texts(),
      visible: this.visible,
      ...(this.hint === undefined ? {} : { hint: this.hint }),
      params: toJsonSchema(this.params),
      reads: this.reads.map((uc) => uc.name),
      data: toJsonSchema(this.data),
      state: this.state === undefined ? undefined : toJsonSchema(this.state),
      actions: Object.values<ScreenAction>(this.actions).map((a) =>
        a.normalize(),
      ),
      locals: Object.values<ScreenLocal>(this.locals).map((l) => l.normalize()),
      primary: this.primary,
      exits: Object.values<ScreenExit>(this.exits).map((e) => e.normalize()),
      ...ScreenDef.notesOf(this.notes),
      refresh: this.refresh.map((r) => r.normalize()),
      catches: this.catches.map((e) => e.code),
      ...(Object.keys(this.catchFields).length === 0
        ? {}
        : { catchFields: this.catchFields }),
      ...(this.sockets.length === 0
        ? {}
        : {
            sockets: this.sockets.map(
              ({ socket, at }): NormalizedScreenSocket => ({
                socket: socket.name,
                at,
              }),
            ),
          }),
      examples: Object.keys(this.examples),
    };
  }
}
