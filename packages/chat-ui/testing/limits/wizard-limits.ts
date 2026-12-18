import {
  ActionInput,
  type ActionView,
  type AnyScreenDef,
  type FormField,
  InputForm,
  type InputSchema,
  type LocalView,
  UiIds,
} from 'dmg-ui';
import {
  type AppChatViews,
  type LimitCut,
  type MessengerCapabilities,
  WizardPreview,
  type WizardPreviewMessage,
} from 'dmg-ui/chat-ui';
import { ChatExamples } from './chat-examples';
import { ExampleFit } from './example-fit';
import type { WizardExample, WizardWorstValue } from './wizard-limits.types';

/** Худший текст поля без предела длины: шаг обрезает значение до 120 знаков. */
const LONG_TEXT = 1000;

/** Невалидный ввод поля: замечание схемы повторяет его и удлиняет шаг. */
const INVALID_INPUT = 'x'.repeat(LONG_TEXT);

/** Худший текст поля даты. */
const DATE_INPUT = '31.12.2099 23:59';

/** Худшее значение булева поля: длина та же, что у «Да». */
const BOOLEAN_INPUT = 'Нет';

/**
 * CH-01 для мастера чата (D-UI-136): для каждого действия (в наборе: своего
 * и варианта вклада места) и локального действия с полями пример строит мастер на пустой форме, на худших значениях
 * и на невалидном вводе, меряет сообщения всех шагов и итога стражем
 * (`ExampleFit.notice`) и называет место нарушения. Действия строк не
 * меряются: их вход собирает ключ строки, а не мастер.
 * @see wizard-limits.test.ts
 */
export class WizardLimits {
  constructor(private readonly examples: ChatExamples) {}

  /** Строки нарушений без `CH-01: ` и области: экран, пример, действие и шаг или итог. */
  check(
    views: AppChatViews,
    capabilities: MessengerCapabilities,
  ): readonly string[] {
    const ids = new UiIds(views.set);
    const preview = new WizardPreview(capabilities);
    const fit = ExampleFit.notice(capabilities);
    const defs = new Map<string, AnyScreenDef>();
    for (const { module } of views.registries()) {
      for (const def of module.screens) defs.set(ids.screen(def), def);
    }
    return this.examples.screens().flatMap((example) => {
      const def = defs.get(example.id);
      if (def === undefined) return [];
      const measured: WizardExample = {
        id: example.id,
        where: ChatExamples.where(example),
        place: example.view.context,
      };
      return [
        ...example.view.actions.flatMap((action) =>
          this.wizard(
            measured,
            views.set.actionsOf(def)[action.name]?.input,
            action,
            preview,
            fit,
          ),
        ),
        ...example.view.locals.flatMap((local) =>
          this.wizard(
            measured,
            def.locals[local.name]?.input,
            local,
            preview,
            fit,
          ),
        ),
      ];
    });
  }

  /** Строки нарушений одного действия: шаги и итог на худших значениях и на невалидном вводе. */
  private wizard(
    example: WizardExample,
    input: InputSchema | undefined,
    item: ActionView | LocalView,
    preview: WizardPreview,
    fit: ExampleFit,
  ): string[] {
    if (input === undefined) return [];
    // Действие строки собирает вход из ключа строки, а не мастером.
    if ('rows' in item && item.rows !== undefined) return [];
    const fields =
      item.fields.length === 0 ? new ActionInput(input).fields() : item.fields;
    if (fields.length === 0) return [];
    const form = InputForm.of(input, {
      fields,
      timeZone: example.place.timeZone,
    });
    const empty = preview.messages(form, example.place);
    this.fill(form);
    const worst = preview.messages(form, example.place);
    this.limit(form);
    const limited = preview.messages(form, example.place);
    this.invalid(form);
    const broken = preview.messages(form, example.place);
    const lines = [...empty, ...worst, ...limited, ...broken].flatMap((shown) =>
      this.lines(example, item.name, shown, fit),
    );
    return [...new Set(lines)];
  }

  /** Худшие значения полей: длиннее предела текст не набирается. */
  private fill(form: InputForm): void {
    for (const field of form.fields()) {
      if (!field.visible) continue;
      form.enter(field.name, WizardLimits.worst(field));
    }
  }

  /**
   * Второй проход набора: ровно `limits.maxLength` выбранных — самые короткие
   * подписи, самые длинные остаются невыбранными с «🚫» на пределе. Так мера
   * видит состояние, в котором человек упёрся в предел набора.
   */
  private limit(form: InputForm): void {
    for (const field of form.fields()) {
      if (!field.visible || field.kind !== 'choices') continue;
      const max = field.limits?.maxLength;
      if (max === undefined) continue;
      const chosen = [...(field.choices ?? [])]
        .sort((left, right) => left.label.length - right.label.length)
        .slice(0, max)
        .map((choice) => String(choice.value));
      form.enter(field.name, chosen);
    }
  }

  /**
   * Невалидный ввод: замечание схемы повторяет строку и удлиняет шаг. Поля с
   * пределом уже меряются худшим значением: второй проход им не нужен.
   */
  private invalid(form: InputForm): void {
    for (const field of form.fields()) {
      if (!field.visible || field.limits !== undefined) continue;
      if (field.kind === 'choice' || field.kind === 'choices') continue;
      form.enter(field.name, INVALID_INPUT);
    }
  }

  /** Сообщения одного шага или итога: строки нарушений с номером варианта кнопки. */
  private lines(
    example: WizardExample,
    action: string,
    shown: WizardPreviewMessage,
    fit: ExampleFit,
  ): string[] {
    const place = `${action}, ${shown.at === '' ? 'итог' : `шаг ${shown.at}`}`;
    return fit
      .cuts(shown.message)
      .map(
        (cut) =>
          `экран ${example.id}, ${example.where}: действие ${place}: ${WizardLimits.problem(cut)}`,
      );
  }

  /** Худшее значение поля по его виду: текст — до предела, набор — все варианты. */
  private static worst(field: FormField): WizardWorstValue {
    switch (field.kind) {
      case 'number':
        return String(field.limits?.max ?? Number.MAX_SAFE_INTEGER);
      case 'boolean':
        return BOOLEAN_INPUT;
      case 'date':
        return DATE_INPUT;
      case 'choice':
        return WizardLimits.longest(field) ?? '';
      case 'choices':
        return (field.choices ?? []).map((choice) => String(choice.value));
      default:
        return 'x'.repeat(field.limits?.maxLength ?? LONG_TEXT);
    }
  }

  /** Самая длинная подпись варианта. */
  private static longest(field: FormField): string | undefined {
    let kept: string | undefined;
    for (const choice of field.choices ?? []) {
      if (kept === undefined || choice.label.length > kept.length) {
        kept = choice.label;
      }
    }
    return kept;
  }

  /** Строка нарушения по разрезу стража. */
  private static problem(cut: LimitCut): string {
    switch (cut.limit) {
      case 'text':
      case 'textWithOptions':
      case 'pressAnswer':
        return `сообщение длиннее лимита ${cut.limit} ${ExampleFit.measure(cut)}`;
      case 'label':
        return `вариант ${(cut.index ?? 0) + 1}: подпись длиннее лимита ${ExampleFit.measure(cut)}`;
      case 'options':
        return `вариантов больше лимита ${ExampleFit.measure(cut)}`;
      case 'link':
        // Шаги мастера кнопок-ссылок не несут: разрез — дефект меры, а не лимит.
        throw new Error('WizardLimits: разрез link в мастере');
      default: {
        const unknownLimit: never = cut.limit;
        throw new Error(
          `WizardLimits: неизвестный лимит ${String(unknownLimit)}`,
        );
      }
    }
  }
}
