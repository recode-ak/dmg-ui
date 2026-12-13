import {
  ActionInput,
  type ActionView,
  type AddressJson,
  type AnyUiAppDef,
  FieldDescription,
  InputForm,
  type InputSchema,
  type InstanceView,
  type LocalView,
  UiIds,
} from 'dmg-ui';
import * as v from 'valibot';
import type { WizardFormFactory, WizardTarget } from '../wizard/wizard.types';

/** Поля снимка, нужные для сверки признака секрета со схемой входа. */
const FORM_FIELDS = v.object({
  fields: v.array(
    v.object({
      name: v.string(),
      secret: v.optional(v.boolean()),
    }),
  ),
});

/**
 * Форма мастера по адресу и цели: схема входа берётся у Def действия или
 * локального действия, поля и режим правки — у вида экрана, зона дат — у
 * места. Ключ повтора выдаёт тот же генератор, что у ключей следов беседы.
 * Снимок формы проверяет ядро: не по схеме — формы нет.
 * @see wizard.test.ts
 */
export class WizardForms implements WizardFormFactory {
  private readonly ids: UiIds;
  private readonly set: AnyUiAppDef['set'];
  /** Зона места последнего связанного вида: разбор дат идёт в ней. */
  private zone: string | undefined;

  constructor(
    app: AnyUiAppDef,
    private readonly requestIds?: () => string,
  ) {
    this.ids = new UiIds(app.set);
    this.set = app.set;
  }

  /** Вид живого экрана: зона дат дальнейшего ввода — его места. */
  bind(view: InstanceView): void {
    this.zone = view.context.timeZone;
  }

  /** Новая форма цели на экране `view`; схемы входа у Def нет — `undefined`. */
  start(
    address: AddressJson,
    target: WizardTarget,
    view: InstanceView,
  ): InputForm | undefined {
    this.bind(view);
    const input = this.inputOf(address, target);
    if (input === undefined) return undefined;
    const action =
      target.kind === 'action' ? this.actionOf(view, target) : undefined;
    const local =
      target.kind === 'local' ? this.localOf(view, target) : undefined;
    return InputForm.of(input, {
      fields: action?.fields ?? local?.fields ?? [],
      ...(action?.editing === undefined ? {} : { editing: action.editing }),
      ...(this.requestIds === undefined ? {} : { requestIds: this.requestIds }),
      timeZone: view.context.timeZone,
    });
  }

  /** Форма из снимка; не восстановилась — `undefined`. */
  fromJson(
    address: AddressJson,
    target: WizardTarget,
    json: unknown,
  ): InputForm | undefined {
    const input = this.inputOf(address, target);
    if (input === undefined) return undefined;
    if (!WizardForms.sameSecrets(input, json)) return undefined;
    const restored = InputForm.fromJson(json, input, {
      ...(this.requestIds === undefined ? {} : { requestIds: this.requestIds }),
      ...(this.zone === undefined ? {} : { timeZone: this.zone }),
    });
    return restored.ok ? restored.value : undefined;
  }

  /**
   * Признак секрета сверяется со схемой входа живого Def: поле формы, которого
   * нет в схеме, и расхождение в любую сторону — форма негодна. Иначе снимок,
   * проживший выкатку, положил бы новый секрет в значения открытым текстом.
   */
  private static sameSecrets(input: InputSchema, json: unknown): boolean {
    const parsed = v.safeParse(FORM_FIELDS, json);
    if (!parsed.success) return false;
    const expected = new Map(
      new ActionInput(input)
        .fields()
        .map((field) => [field.name, FieldDescription.secret(field)]),
    );
    return parsed.output.fields.every(
      (field) => expected.get(field.name) === (field.secret === true),
    );
  }

  /**
   * Подпись цели — «Незаконченный ввод: «<подпись>»»; цели в наборе нет —
   * `undefined`. Действия — в наборе: свои и варианты вкладов мест.
   */
  label(address: AddressJson, target: WizardTarget): string | undefined {
    const def = this.ids.findScreen(address.screen);
    if (def === undefined) return undefined;
    return target.kind === 'action'
      ? this.set.actionsOf(def)[target.action]?.label
      : def.locals[target.local]?.label;
  }

  /** Схема входа цели; экрана или действия в наборе нет — `undefined`. */
  private inputOf(
    address: AddressJson,
    target: WizardTarget,
  ): InputSchema | undefined {
    const def = this.ids.findScreen(address.screen);
    if (def === undefined) return undefined;
    return target.kind === 'action'
      ? this.set.actionsOf(def)[target.action]?.input
      : def.locals[target.local]?.input;
  }

  private actionOf(
    view: InstanceView,
    target: Extract<WizardTarget, { kind: 'action' }>,
  ): ActionView | undefined {
    return view.actions.find((item) => item.name === target.action);
  }

  private localOf(
    view: InstanceView,
    target: Extract<WizardTarget, { kind: 'local' }>,
  ): LocalView | undefined {
    return view.locals.find((item) => item.name === target.local);
  }
}
