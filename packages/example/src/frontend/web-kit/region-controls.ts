import {
  type FieldBinding,
  FieldInput,
  FORM_TEXTS,
  type FormField,
  type InputForm,
} from 'dmg-ui';
import {
  FormSubmitGate,
  PAGE_TEXTS,
  type PageForm,
  type PageFormSet,
  WidgetRegistry,
} from 'dmg-ui/web-ui';
import { CHOSEN_WIDGET_KEYS, FIELD_WIDGET_KEYS } from './field-widgets.const';
import { LinkModels } from './link-model';
import type {
  ActionModel,
  FieldBounds,
  FieldModel,
  FormModel,
  ScreenControls,
  StepperModel,
} from './region-model.types';
import { RowBlocks } from './row-blocks';
import { FIELD_HOTKEY, FIELD_TEXTS, PERSON_FIELD } from './view-texts.const';

/**
 * Действия, формы, ссылки и блоки строк экрана из модели формы пакета:
 * действие без полей — кнопка, с полями — форма, действие-ссылка —
 * `LinkModel` (`href` только по безопасному адресу, D-UI-168), действие
 * строки — кнопки блока строк (`RowBlocks`), его форма выбора не идёт.
 * Локальные действия и жесты строк (`open`) в кнопки и формы не идут.
 * Доступность — как её говорят ворота «Отправить» (`FormSubmitGate`),
 * вид поля — ключ реестра виджетов, значения и замечания — привязки ядра.
 * Модель строится заново по живому состоянию форм на каждый вызов.
 */
export class RegionControls {
  /** Реестр ключей: исполнителя выбирают из людей примера, остальное — по виду поля. */
  private readonly widgets = WidgetRegistry.of<string>(
    Object.fromEntries(FIELD_WIDGET_KEYS.map((key) => [key, key])),
  ).forField(PERSON_FIELD, 'person');

  constructor(private readonly gestureActions: readonly string[]) {}

  of(set: PageFormSet): ScreenControls {
    const actions: ActionModel[] = [];
    const forms: FormModel[] = [];
    for (const page of set.forms) {
      if (
        page.kind !== 'action' ||
        page.row === true ||
        this.gestureActions.includes(page.name)
      ) {
        continue;
      }
      const form = page.form === undefined ? undefined : this.form(page);
      if (form === undefined || form.fields.length === 0) {
        const gate = FormSubmitGate.of(page);
        actions.push({
          name: page.name,
          label: page.label,
          enabled: gate.enabled,
          ...(gate.reason === undefined ? {} : { reason: gate.reason }),
        });
      } else {
        forms.push(form);
      }
    }
    const links = set.links.map((link) => LinkModels.of(link.label, link.link));
    const blocks = RowBlocks.of(set.rows, this.gestureActions);
    return { actions, forms, links, blocks };
  }

  /** Модель одной формы страницы по её живой форме ядра; формы нет — дефект кода. */
  form(page: PageForm): FormModel {
    const live = page.form;
    if (live === undefined) {
      throw new Error(`RegionControls: у действия ${page.name} нет формы`);
    }
    const snapshot = live.snapshot();
    const gate = FormSubmitGate.of(page);
    const stepper = this.stepper(page, live);
    const names =
      stepper === undefined
        ? snapshot.fields.filter((field) => field.visible).map((f) => f.name)
        : [stepper.current];
    const fields = names.map((name, index) =>
      this.field(live.bind(name), page.primary && index === 0),
    );
    return {
      kind: page.kind,
      name: page.name,
      label: page.label,
      available: page.available,
      enabled: gate.enabled,
      ...(gate.reason === undefined ? {} : { reason: gate.reason }),
      primary: page.primary,
      fields,
      issues: snapshot.notes,
      shape: this.shape(fields, stepper),
      ...(stepper === undefined ? {} : { stepper }),
    };
  }

  /** Шаговый режим: текущий шаг, чипы и положение; видимых шагов нет — режима нет. */
  private stepper(page: PageForm, live: InputForm): StepperModel | undefined {
    const { stepper } = page;
    if (stepper === undefined) return undefined;
    const current = stepper.current();
    const text = stepper.text();
    if (current === undefined || text === undefined) return undefined;
    const chips = stepper.chips();
    const { reason } = live.bind(current);
    return {
      current,
      text,
      chips,
      first: chips[0]?.name === current,
      last: chips.at(-1)?.name === current,
      ...(reason === undefined ? {} : { reason }),
    };
  }

  /**
   * Структура формы строкой: набор показанных полей с ключом виджета и
   * вариантами, шаги. Выбор человека входит только у флажка, радио, шкалы и
   * набора флажков — значение прочих полей держит элемент.
   */
  private shape(
    fields: readonly FieldModel[],
    stepper: StepperModel | undefined,
  ): string {
    return JSON.stringify({
      fields: fields.map((field) => [
        field.name,
        field.widget,
        (field.choices ?? []).map((choice) =>
          CHOSEN_WIDGET_KEYS.has(field.widget)
            ? [choice.value, choice.chosen]
            : choice.value,
        ),
      ]),
      steps:
        stepper === undefined
          ? undefined
          : [stepper.current, stepper.chips.map((chip) => chip.name)],
    });
  }

  private field(binding: FieldBinding, hotkey: boolean): FieldModel {
    const { field } = binding;
    const help = this.help(field);
    const bounds = field.kind === 'number' ? this.bounds(field) : undefined;
    const counter = this.counter(binding);
    return {
      name: field.name,
      label: field.label,
      optional: field.optional,
      widget: this.widgets.keyOf(binding),
      value: binding.text,
      ...(binding.choices === undefined ? {} : { choices: binding.choices }),
      ...(help === undefined ? {} : { help }),
      ...(bounds === undefined ? {} : { bounds }),
      ...(hotkey ? { hotkey: FIELD_HOTKEY } : {}),
      ...(counter === undefined ? {} : { counter }),
      ...(field.secret === true
        ? {
            secretState: field.assigned
              ? FORM_TEXTS.secretSet
              : FORM_TEXTS.secretUnset,
          }
        : {}),
      issues: binding.issues,
    };
  }

  /** Счётчик длинного текста против предела и выбранного из набора. */
  private counter(binding: FieldBinding): string | undefined {
    const { field, choices } = binding;
    if (field.kind === 'choices') {
      const chosen = (choices ?? []).filter((choice) => choice.chosen).length;
      return PAGE_TEXTS.chosen(chosen, choices?.length ?? 0);
    }
    const max = field.limits?.maxLength;
    if (field.long !== true || field.secret === true || max === undefined) {
      return undefined;
    }
    return PAGE_TEXTS.counter(binding.text.length, max);
  }

  private bounds(field: FormField): FieldBounds | undefined {
    const { limits } = field;
    if (limits === undefined) return undefined;
    return {
      ...(limits.min === undefined ? {} : { min: limits.min }),
      ...(limits.max === undefined ? {} : { max: limits.max }),
      step: limits.integer ? 1 : 'any',
    };
  }

  /**
   * Подсказка, пример, пределы, формат момента и «пусто — оставить» секрета
   * через «; ». У логического поля примера нет: ответ — «Да» или «Нет».
   */
  private help(field: FormField): string | undefined {
    const limits = new FieldInput(field).limitsText();
    const moment =
      field.kind === 'date' &&
      field.format !== undefined &&
      field.format !== 'date';
    const parts = [
      field.hint,
      field.example === undefined || field.kind === 'boolean'
        ? undefined
        : `${FIELD_TEXTS.example}: ${field.example}`,
      limits === undefined ? undefined : `${FIELD_TEXTS.limits}: ${limits}`,
      moment && field.format !== undefined
        ? FORM_TEXTS.format(field.format)
        : undefined,
      field.secret === true && field.assigned
        ? FORM_TEXTS.secretHint
        : undefined,
    ].filter((part) => part !== undefined);
    return parts.length === 0 ? undefined : parts.join('; ');
  }
}
