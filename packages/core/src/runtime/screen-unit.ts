import type { DomainError, Result, TraceJson } from 'dmg-core';
import { Address } from '../address/address';
import { DataPath } from '../manifest/data-path';
import { PlugAction } from '../manifest/plug-action';
import type { PlugShow } from '../manifest/plug-show';
import type { ScreenAction } from '../manifest/screen-action';
import type {
  AnyScreenDef,
  DataOf,
  ParamsOf,
  StateOf,
} from '../manifest/screen-def.types';
import type { ScreenLocal } from '../manifest/screen-local';
import { SchemaCheck } from '../schema/schema-check';
import type { ActionContext } from '../screen/action-context.types';
import type { InputRejection } from '../screen/action-input.types';
import type { Availability } from '../screen/availability';
import { CodeDefect } from '../screen/code-defect';
import { PlugRefused } from '../screen/plug-refused';
import type { ScreenCode } from '../screen/screen-code';
import type {
  ActionEditing,
  AfterPlugContext,
  AvailabilityContext,
  LoadContext,
  PlugsPort,
} from '../screen/screen-code.types';
import { ScreenLogic } from '../screen/screen-logic';
import type { ActionName, LocalName } from '../screen/screen-logic.types';
import type { Transition } from '../screen/transition.types';
import type { RenderContext } from './context.types';
import { DeclaredReads } from './declared-reads';
import { ExampleCheck } from './example-check';
import type { ActionView, LocalView } from './outcome.types';
import {
  OPEN_SHOW,
  type PlugShowFlags,
  type PlugUnit,
  type WatchPlug,
} from './plug-unit';
import { PlugsPorts } from './plugs-port';
import type { UcPort } from './ports.types';
import { RefusalText } from './refusal-text';
import { READ_ONLY_TEXT } from './screen-runtime.const';
import type {
  ErasedStep,
  ErasedStepContext,
  ScreenFrame,
  UnitBinding,
  UnitLoad,
  UnitPresentation,
} from './screen-unit.types';
import type { UcCalls } from './uc-calls';

export type {
  AnyScreenUnit,
  ErasedStep,
  ErasedStepContext,
  ScreenFrame,
  UnitBinding,
  UnitLoad,
  UnitPresentation,
} from './screen-unit.types';

/** Порты загрузки: сборка вызова, порт UC, след. */
type LoadIo = {
  readonly calls: UcCalls;
  readonly ucs: UcPort;
  readonly trace: TraceJson;
  /** Спрошенный вклад — на подписку; без неё показ не подписывает. */
  readonly watch?: WatchPlug;
};

/** Показ вклада варианта в кадре и его юнит. */
type PlugFrame = {
  readonly unit: PlugUnit;
  readonly show: PlugShow;
};

/**
 * Экран для исполнителя: Def, код и `ScreenLogic` под API без типа экрана.
 * Код сверяется с манифестом в конструкторе: нет `load` или `done` у
 * действия, шаг у действия-ссылки (D-UI-168) — бросок с именем. Бросок кода
 * при загрузке — дефект в итоге. Действия — из связи со сборкой набора
 * (`UnitBinding`: свои и варианты вкладов мест), без неё — `def.actions`.
 * Шаг варианта вклада строит юнит: у решения вход UC — `command` кода
 * вклада по показу в `data`, исход — свой экран с заметкой вклада; у
 * перехода — адрес `go` кода вклада; у ссылки шага нет. Вариант виден, только
 * когда показ его вклада есть в `data` по пути места; доступность, варианты
 * и начальные значения полей — от кода вклада по показу.
 */
export class ScreenUnit<D extends AnyScreenDef = AnyScreenDef> {
  /** Причина отключения действий с `uc` при «только чтении» (D-UI-11). */
  static readonly READ_ONLY_TEXT = READ_ONLY_TEXT;

  readonly def: AnyScreenDef;
  /** Действия экрана в сборке: свои и варианты вкладов его мест. */
  readonly actions: Readonly<Record<string, ScreenAction>>;
  /** Отказы своих действий и загрузки — по `catches` экрана. */
  readonly refusals: RefusalText;
  private readonly logic: ScreenLogic<D>;
  private readonly plugs: readonly PlugUnit[];
  private readonly plugRefusals: ReadonlyMap<string, RefusalText>;
  private readonly steps: ReadonlyMap<string, ErasedStep>;
  private readonly after: ((ctx: AfterPlugContext<D>) => unknown) | undefined;
  private readonly loader: (
    ctx: LoadContext<D>,
  ) => Promise<Result<DataOf<D>, DomainError>>;

  /**
   * `anySubject` — код с субъектом любого типа проекта (`never` — верхний тип по
   * субъекту). Ядро субъекта не разбирает: он приходит из контекста рендера
   * (`RenderContext.subject`) — тот же объект, что получает Policy, — и тип
   * субъекта согласует корень сборки проекта. Поэтому код приводится к
   * непрозрачному субъекту здесь, в одном месте.
   */
  constructor(def: D, anySubject: ScreenCode<D, never>, binding?: UnitBinding) {
    const code = anySubject as ScreenCode<D, unknown>;
    this.def = def;
    this.actions = binding?.actions ?? def.actions;
    this.plugs = binding?.plugs ?? [];
    this.refusals = new RefusalText(
      def.catches,
      def.catchFields,
      def.catchForms,
    );
    this.logic = new ScreenLogic(def, code, this.actions);
    const load = code.load;
    if (load === undefined) {
      throw new CodeDefect(`Экран ${def.name}: код экрана не задал load`);
    }
    this.loader = (ctx) => load.call(code, ctx);
    this.after = code.afterPlug?.bind(code);
    // Шаги зовёт только экземпляр этого юнита с `ErasedStepContext`,
    // собранным по схемам экрана и действия; по имени-строке TS этой связи
    // не выводит.
    const all = code.actions as Readonly<
      Record<string, ErasedStep | undefined>
    >;
    const steps = new Map<string, ErasedStep>();
    const plugRefusals = new Map<string, RefusalText>();
    for (const [name, action] of Object.entries(this.actions)) {
      if (action instanceof PlugAction) {
        // У ссылки шага нет: её открывает канал (D-UI-168).
        if (action.link === undefined) steps.set(name, this.plugStep(action));
        plugRefusals.set(
          name,
          new RefusalText(action.catches.map((c) => c.error)),
        );
        continue;
      }
      const step = all[name];
      if (action.link !== undefined) {
        if (step !== undefined) {
          throw new CodeDefect(
            `Экран ${def.name}: код экрана задал шаг действию-ссылке ${name}`,
          );
        }
        continue;
      }
      if (step?.done === undefined) {
        throw new CodeDefect(
          `Экран ${def.name}: код экрана не задал done у действия ${name}`,
        );
      }
      steps.set(name, step);
    }
    this.steps = steps;
    this.plugRefusals = plugRefusals;
  }

  /** Действие экрана в сборке по имени; нет такого — `undefined`. */
  action(name: string): ScreenAction | undefined {
    return Object.hasOwn(this.actions, name) ? this.actions[name] : undefined;
  }

  /**
   * Отказы действия: у варианта вклада — по `catches` варианта, у своего
   * действия — по `catches` экрана (`refusals`).
   */
  refusalsOf(name: string): RefusalText {
    return this.plugRefusals.get(name) ?? this.refusals;
  }

  /** Есть ли локальное действие с таким именем. */
  hasLocal(name: string): boolean {
    return Object.hasOwn(this.def.locals, name);
  }

  /** Шаги действия манифеста; наличие проверил конструктор. */
  step(name: string): ErasedStep {
    const step = this.steps.get(name);
    if (step === undefined) {
      throw new CodeDefect(`Экран ${this.def.name}: нет действия ${name}`);
    }
    return step;
  }

  /**
   * Что назвал `afterPlug` кода экрана по кадру до решения вклада; метода нет
   * — `undefined`. Ответ не сверен, бросок — наружу.
   */
  afterPlug(frame: ScreenFrame, context: ActionContext): unknown {
    const { data } = this.typed(frame);
    const params = this.typedParams(frame.params);
    return this.after?.({ params, data, context });
  }

  /**
   * Загрузка через объявленные `reads`, данные — по схеме, состояние —
   * `prevState` по схеме или начальное. `flags` — что решает о показах
   * вкладов исполнитель: «только чтение» вида отключает варианты-решения,
   * отрезанные составом приложения варианты скрыты. Непойманный отказ вклада
   * (`PlugRefused`) — отказ по `catches` экрана. Не бросает.
   */
  async load(
    params: unknown,
    io: LoadIo,
    context: ActionContext,
    prevState: unknown,
    flags: PlugShowFlags = OPEN_SHOW,
  ): Promise<UnitLoad> {
    const reads = new DeclaredReads({
      owner: `Экран ${this.def.name}`,
      reads: this.def.reads,
      ...io,
    });
    try {
      const loaded = await this.loader({
        params: this.typedParams(params),
        read: reads.read,
        plugs: this.plugsPort(io, context, flags),
        context,
      });
      if (!loaded.ok) {
        return { kind: 'refused', refusal: this.refusals.of(loaded.error) };
      }
      const data = new SchemaCheck(this.logic.def.data).run(loaded.value);
      if (!data.ok) {
        const fields = data.error.map((issue) => issue.field ?? '—');
        return this.defect(
          `данные загрузки не по схеме (поля: ${fields.join(', ')})`,
        );
      }
      const state = this.logic.restoreState(prevState, data.value);
      return { kind: 'ready', data: data.value, state };
    } catch (error) {
      // Отказ вклада, который хозяин не поймал, — отказ самого экрана.
      if (error instanceof PlugRefused) {
        const refusal = this.refusals.of(error.error);
        return { kind: 'refused', refusal, plug: error.plug };
      }
      return { kind: 'defect', cause: error };
    }
  }

  /**
   * Кадр по именованному примеру Def: `params` и `data` — по схемам,
   * `state` — по схеме, а без него в примере — начальное (`restoreState`).
   * Нет примера или значение не по схеме — бросок `CodeDefect` с полями.
   * `data` — подмена данных примера до сверки (показ вклада, D-UI-205).
   */
  exampleFrame(
    name: string,
    data: (raw: unknown) => unknown = (raw) => raw,
  ): ScreenFrame {
    const check = new ExampleCheck(`Экран ${this.def.name}`);
    const example = check.find(this.def.examples, name);
    const where = `пример ${name}`;
    const params = check.value(
      this.def.params,
      example.params,
      `${where}: params`,
    );
    const checked = check.value(
      this.logic.def.data,
      data(example.data),
      `${where}: data`,
    );
    const schema = this.def.state;
    const state =
      schema === undefined || example.state === undefined
        ? this.logic.restoreState(undefined, checked)
        : check.value(schema, example.state, `${where}: state`);
    return { params, data: checked, state };
  }

  /**
   * Действия и локальные действия для вида. Порядок: «только чтение»
   * отключает действия с `uc` текстом ядра (функция доступности не
   * зовётся), затем ответ кода экрана; скрытое в вид не попадает.
   * Действие-ссылка — только доступная и с адресом (`linkView`); вариант
   * вклада — только при показе его вклада в `data` (`variantView`).
   */
  present(frame: ScreenFrame, context: RenderContext): UnitPresentation {
    const { data, state } = this.typed(frame);
    const ctx = this.judged(frame, context);
    const actions: ActionView[] = [];
    for (const action of Object.values<ScreenAction>(this.actions)) {
      const name = this.actionName(action.name);
      if (action instanceof PlugAction) {
        const view = this.variantView(action, frame, context);
        if (view !== undefined) actions.push(view);
        continue;
      }
      if (action.link !== undefined) {
        const link = this.linkView(action, action.link, data, ctx);
        if (link !== undefined) actions.push(link);
        continue;
      }
      const answer: Availability =
        context.readOnly && action.uc !== undefined
          ? { kind: 'disabled', text: ScreenUnit.READ_ONLY_TEXT }
          : this.logic.availability(name, ctx);
      if (answer.kind === 'hidden') continue;
      const editing = this.editing(name, frame);
      actions.push({
        name: action.name,
        ...(action.hint === undefined ? {} : { hint: action.hint }),
        availability: answer,
        fields: this.logic.fields(name, data, state),
        ...(editing === undefined ? {} : { editing }),
        ...(action.confirm === undefined ? {} : { confirm: action.confirm }),
        ...this.rowsOf(name, data),
      });
    }
    const locals: LocalView[] = [];
    for (const local of Object.values<ScreenLocal>(this.def.locals)) {
      const name = this.localName(local.name);
      const answer = this.logic.availability(name, ctx);
      if (answer.kind === 'hidden') continue;
      locals.push({
        name: local.name,
        ...(local.hint === undefined ? {} : { hint: local.hint }),
        availability: answer,
        fields: this.logic.fields(name, data, state),
      });
    }
    return { actions, locals };
  }

  /**
   * Вид действия-ссылки (D-UI-168): адрес — непустая строка по пути `link`
   * в данных (`DataPath.filled`), ответ кода — «доступно»; иначе ссылки в
   * виде нет. «Только чтение» ссылку не гасит: она ничего не меняет.
   */
  private linkView(
    action: ScreenAction,
    path: string,
    data: DataOf<D>,
    ctx: AvailabilityContext<D>,
  ): ActionView | undefined {
    const link = DataPath.filled(data, path);
    if (link === undefined) return undefined;
    const answer = this.logic.availability(this.actionName(action.name), ctx);
    if (answer.kind !== 'available') return undefined;
    return {
      name: action.name,
      ...(action.hint === undefined ? {} : { hint: action.hint }),
      availability: answer,
      fields: [],
      link,
    };
  }

  /**
   * Вид варианта вклада по показу его вклада в кадре: показа нет или ответ
   * «скрыто» — вида нет; ответ — от юнита вклада (`PlugUnit.availability`,
   * с «только чтением»). Ссылка — только доступная и с адресом из данных
   * вклада; у прочих — поля входа с вариантами и начальными значениями кода
   * вклада, подтверждение.
   */
  private variantView(
    action: PlugAction,
    frame: ScreenFrame,
    context: RenderContext,
  ): ActionView | undefined {
    const shown = this.plugFrame(action, frame.data);
    if (shown === undefined) return undefined;
    const ctx = this.showContext(shown.show, context);
    const answer = shown.unit.availability(action, ctx, context.readOnly);
    if (answer.kind === 'hidden') return undefined;
    const head = {
      name: action.name,
      ...(action.hint === undefined ? {} : { hint: action.hint }),
    };
    if (action.link !== undefined) {
      const link = DataPath.filled(shown.show.data, action.link);
      if (link === undefined || answer.kind !== 'available') return undefined;
      return { ...head, availability: answer, fields: [], link };
    }
    const { data, state } = this.typed(frame);
    return {
      ...head,
      availability: answer,
      fields: this.logic.fields(
        this.actionName(action.name),
        data,
        state,
        shown.unit.fieldValues(action.variant, ctx),
      ),
      ...(action.confirm === undefined ? {} : { confirm: action.confirm }),
    };
  }

  /**
   * Ответ кода о действии или локальном действии манифеста сейчас; вариант
   * вклада без показа его вклада в `data` — скрыт, с показом — ответ кода
   * вклада (без «только чтения»: его проверил исполнитель раньше).
   */
  availability(
    name: string,
    frame: ScreenFrame,
    context: ActionContext,
  ): Availability {
    if (this.hasLocal(name)) {
      return this.logic.availability(
        this.localName(name),
        this.judged(frame, context),
      );
    }
    const known = this.actionName(name);
    const action = this.actions[known];
    if (action instanceof PlugAction) {
      const shown = this.plugFrame(action, frame.data);
      if (shown === undefined) return { kind: 'hidden' };
      return shown.unit.availability(
        action,
        this.showContext(shown.show, context),
        false,
      );
    }
    return this.logic.availability(known, this.judged(frame, context));
  }

  /**
   * Режим правки действия по кадру: `version` — версия записи, которую видел
   * человек. Одна точка для вида (`present`) и исполнителя: действие без
   * полей несёт ту же версию, что и форма.
   */
  editing(name: string, frame: ScreenFrame): ActionEditing | undefined {
    const { data, state } = this.typed(frame);
    return this.logic.editing(this.actionName(name), data, state);
  }

  /** Сырой вход действия манифеста по его схеме; у действия строки — и по строкам кадра. */
  checkInput(
    name: string,
    raw: unknown,
    frame: ScreenFrame,
  ): Result<unknown, InputRejection> {
    const { data } = this.typed(frame);
    return this.logic.checkInput(this.actionName(name), raw, data);
  }

  /** Строки действия строки для вида; у прочих действий ключа нет. */
  private rowsOf(
    name: ActionName<D>,
    data: DataOf<D>,
  ): Pick<ActionView, 'rows' | 'many'> {
    const rows = this.logic.rows(name, data);
    if (rows === undefined) return {};
    const many = this.actions[name]?.row?.many === true;
    return many ? { rows, many } : { rows };
  }

  /** Локальное действие: новое состояние или отказ на вход. */
  applyLocal(
    name: string,
    raw: unknown,
    frame: ScreenFrame,
  ): Result<unknown, InputRejection> {
    const { data, state } = this.typed(frame);
    return this.logic.applyLocal(this.localName(name), raw, state, data);
  }

  /**
   * Порт показа вкладов загрузки: место не на этом экране — дефект; признаки
   * показа — в ответы показа.
   */
  private plugsPort(
    io: LoadIo,
    context: ActionContext,
    flags: PlugShowFlags,
  ): PlugsPort {
    return PlugsPorts.of(
      {
        owner: `Экран ${this.def.name}`,
        where: 'на экране',
        sockets: this.def.sockets,
      },
      this.plugs,
      (unit, given) => unit.show(given, io, context, flags),
    );
  }

  /**
   * Шаг варианта вклада: у перехода — адрес `go` кода вклада по показу; у
   * решения вход — `command` кода вклада, исход — свой экран с заметкой
   * вклада.
   */
  private plugStep(action: PlugAction): ErasedStep {
    const unit = this.plugs.find((plug) => plug.def === action.plug);
    if (unit === undefined) {
      throw new CodeDefect(
        `Экран ${this.def.name}: нет кода вклада ${action.plug.name} для действия ${action.name}`,
      );
    }
    if (action.kind === 'go') {
      return {
        done: (ctx) => {
          const show = this.shown(action, ctx.data);
          return unit.go(action.variant, {
            data: show.data,
            given: show.given,
            input: ctx.input,
            context: ctx.context,
          });
        },
      };
    }
    const noted = (ctx: ErasedStepContext, outcome: string): Transition => ({
      to: new Address(this.def, ctx.params),
      note: {
        plug: action.plug,
        variant: action.variant,
        outcome,
        data: this.shown(action, ctx.data).data,
      },
    });
    return {
      command: (ctx) => {
        const show = this.shown(action, ctx.data);
        return unit.command(action.variant, {
          data: show.data,
          given: show.given,
          input: ctx.input,
          context: ctx.context,
        });
      },
      done: (ctx) => noted(ctx, 'done'),
      caught: (ctx, error) => noted(ctx, error.code),
    };
  }

  /** Показ вклада варианта в кадре и юнит вклада; показа нет — `undefined`. */
  private plugFrame(action: PlugAction, data: unknown): PlugFrame | undefined {
    const show = this.showOf(action, data);
    if (show === undefined) return undefined;
    const unit = this.plugs.find((plug) => plug.def === action.plug);
    if (unit === undefined) {
      throw new CodeDefect(
        `Экран ${this.def.name}: нет кода вклада ${action.plug.name} для действия ${action.name}`,
      );
    }
    return { unit, show };
  }

  /** Вход кода вклада по показу: данные, что дал сервис, контекст кода. */
  private showContext(show: PlugShow, context: ActionContext) {
    const { locale, timeZone, subject } = context;
    return {
      data: show.data,
      given: show.given,
      context: { locale, timeZone, subject },
    };
  }

  /** Показ вклада варианта в `data`; нет — дефект (доступность его проверила). */
  private shown(action: PlugAction, data: unknown): PlugShow {
    const show = this.showOf(action, data);
    if (show === undefined) {
      throw new CodeDefect(
        `Экран ${this.def.name}: нет показа вклада ${action.plug.name} для действия ${action.name}`,
      );
    }
    return show;
  }

  /**
   * Показ вклада варианта в `data` по путям мест его места: значение пути —
   * показ или список показов, свой — по имени вклада.
   */
  private showOf(action: PlugAction, data: unknown): PlugShow | undefined {
    for (const { socket, at } of this.def.sockets) {
      if (socket !== action.plug.socket) continue;
      const value = DataPath.value(data, at);
      for (const item of Array.isArray(value) ? value : [value]) {
        if (
          typeof item === 'object' &&
          item !== null &&
          'plug' in item &&
          item.plug === action.plug.name
        ) {
          // Показ кладёт в `data` код экрана из порта показа, данные экрана
          // сверены его схемой (`PlugShow.schema` места).
          return item as PlugShow;
        }
      }
    }
    return undefined;
  }

  /** Вход функции доступности: кадр, субъект и контекст кода (место и субъект). */
  private judged(
    frame: ScreenFrame,
    context: ActionContext,
  ): AvailabilityContext<D> {
    const { data, state } = this.typed(frame);
    const { locale, timeZone, subject } = context;
    return {
      params: this.typedParams(frame.params),
      data,
      state,
      subject,
      context: { locale, timeZone, subject },
    };
  }

  /** Текст дефекта с именем экрана. */
  private defect(text: string): UnitLoad {
    return {
      kind: 'defect',
      cause: new CodeDefect(`Экран ${this.def.name}: ${text}`),
    };
  }

  /**
   * Значения экземпляра в типах экрана. Кадр собирает экземпляр этого
   * юнита или `ScreenPreview`: параметры — из адреса или `exampleFrame` по
   * схеме `params`, данные и состояние — из `load` или `exampleFrame` выше
   * (схемы `data`, `state`).
   */
  private typed(frame: ScreenFrame): {
    readonly data: DataOf<D>;
    readonly state: StateOf<D>;
  } {
    return frame as { readonly data: DataOf<D>; readonly state: StateOf<D> };
  }

  /** Параметры адреса этого экрана — выход его схемы `params` (см. `typed`). */
  private typedParams(params: unknown): ParamsOf<D> {
    return params as ParamsOf<D>;
  }

  /** Имя из манифеста; проверено здесь, TS не сужает строку до ключа. */
  private actionName(name: string): ActionName<D> {
    if (this.action(name) === undefined) {
      throw new CodeDefect(`Экран ${this.def.name}: нет действия ${name}`);
    }
    return name as ActionName<D>;
  }

  /** То же для локального действия. */
  private localName(name: string): LocalName<D> {
    if (!this.hasLocal(name)) {
      throw new CodeDefect(
        `Экран ${this.def.name}: нет локального действия ${name}`,
      );
    }
    return name as LocalName<D>;
  }
}
