import { describe, expect, test } from 'bun:test';
import { ok } from 'dmg-core';
import { ExampleAppDef } from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type FieldChoices,
  fieldWhen,
  ScreenCode,
  ScreenDef,
  UiAppDef,
  UiModuleDef,
  UiSetDef,
} from 'dmg-ui';
import {
  AppChatViews,
  ChatViews,
  DIALOG_CHANNEL,
  type MessengerCapabilities,
  ScreenPresenter,
} from 'dmg-ui/chat-ui';
import {
  ExampleUiSetDef,
  exampleCodes,
  exampleDialogViews,
} from 'dmg-ui/example';
import { testRenderContext } from 'dmg-ui/testing/fixtures';
import * as v from 'valibot';
import { ChatExamples, MemoryMessenger } from '../index';
import { WizardLimits } from './wizard-limits';

// CH-01 для мастера чата (D-UI-136): для каждого
// действия и локального действия примера с полями строится мастер на пустой
// форме и на форме с худшими значениями (текст — до `limits.maxLength`, без
// предела — 1000 знаков), меряются сообщения всех шагов и итога по
// возможностям мессенджера (`ExampleFit.notice`). Строка нарушения — без
// `CH-01: ` и без области: `экран <id>, пример <имя>: действие <имя>,
// <шаг <поле> | итог>: <нарушение>`; нарушение — как у показа экрана без
// номера сообщения: `сообщение длиннее лимита <лимит> (<n> из <max> <ед.>)`
// или `вариант <k>: подпись длиннее лимита (<n> из <max> <ед.>)`. Действия
// строк не меряются; на тесном мессенджере (меньше трёх кнопок) сообщений у
// предпросмотра нет — мастер там не меряется.

const EDITING = MemoryMessenger.editing().capabilities;
const WINDOWED = MemoryMessenger.windowed(() => 0).capabilities;

/** Возможности формы мессенджера: единица `utf16`, 100 кнопок, подпись до 64. */
const UTF16_SHAPED: MessengerCapabilities = {
  ...EDITING,
  name: 'memory-utf16',
  options: { max: 100, label: { max: 64, unit: 'utf16' }, ref: 64 },
};

/** Просторные возможности с урезанными полями — подставной мессенджер теста. */
const tight = (
  over: Partial<MessengerCapabilities>,
): MessengerCapabilities => ({
  ...EDITING,
  name: 'memory-tight',
  ...over,
});

/** Лимит подписи варианта при прочих просторных лимитах вариантов. */
const labelLimit = (max: number): MessengerCapabilities['options'] => ({
  ...EDITING.options,
  label: { max, unit: 'grapheme' },
});

// С субъектом примеров в карточке задачи видны «Назначить» (одно поле) и
// «Напомнить» (два поля, итог с «✅ Отправить»); без субъекта — только «К списку».
const EXAMPLES = await ChatExamples.collect({
  set: ExampleUiSetDef,
  codes: exampleCodes(),
  context: testRenderContext,
});

const examples = new WizardLimits(EXAMPLES);

describe('WizardLimits: примеры пакета', () => {
  test.each([
    ['editing', EDITING],
    ['windowed', WINDOWED],
    ['utf16', UTF16_SHAPED],
  ] as const)(
    'на возможностях %s: ни одного разреза у шагов и итога',
    (_name, capabilities) => {
      expect(examples.check(exampleDialogViews(), capabilities)).toEqual([]);
    },
  );

  test('подпись «✅ Отправить» длиннее options.label — нарушение итога «Напомнить» с номером кнопки: мастер меряется', () => {
    const lines = examples.check(
      exampleDialogViews(),
      tight({ options: labelLimit(10) }),
    );

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран exampleUi\/todo\/taskCard, пример (open|done): действие remind, итог: вариант 2: подпись длиннее лимита \(\d+ из 10 grapheme\)$/,
      ),
    );
  });

  test('текст шага длиннее textWithOptions — строки о полях «Создать» и «Назначить»; действие строки «Открыть задачу» не меряется', () => {
    const lines = examples.check(
      exampleDialogViews(),
      tight({ textWithOptions: { max: 20, unit: 'codePoint' } }),
    );

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран exampleUi\/todo\/taskList, пример full: действие create, шаг title: сообщение длиннее лимита textWithOptions \(\d+ из 20 codePoint\)$/,
      ),
    );
    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран exampleUi\/todo\/taskCard, пример open: действие assign, шаг assigneeId: /,
      ),
    );
    expect(lines.some((line: string) => line.includes('действие open,'))).toBe(
      false,
    );
  });

  test('меньше трёх кнопок (`options.max`) — мастер не меряется, даже на тесных текстах', () => {
    const lines = examples.check(
      exampleDialogViews(),
      tight({
        options: { ...EDITING.options, max: 2 },
        textWithOptions: { max: 20, unit: 'codePoint' },
      }),
    );

    expect(lines).toEqual([]);
  });
});

/** Форма из двух полей: «Заметка» без предела длины и «Метка» до 10 знаков. */
const FillInput = v.object({
  note: v.pipe(v.string(), v.title('Заметка')),
  tag: v.pipe(v.string(), v.maxLength(10), v.title('Метка')),
});

/** Два коротких варианта и три длинных: набор до двух — на пределе выбраны короткие, длинные невыбраны. */
const MEMBER_CHOICES = [
  { value: 'a', label: 'Аня' },
  { value: 'b', label: 'Борис' },
  {
    value: 'c',
    label: `Очень длинное имя участника номер три ${'в'.repeat(40)}`,
  },
  {
    value: 'd',
    label: `Очень длинное имя участника номер четыре ${'г'.repeat(40)}`,
  },
  {
    value: 'e',
    label: `Очень длинное имя участника номер пять ${'д'.repeat(40)}`,
  },
] as const;

/** Форма с условным полем: «Почему» видно, пока «Причина» не заполнена. */
const WhyInput = v.object({
  reason: v.optional(v.pipe(v.string(), v.maxLength(10), v.title('Причина'))),
  why: v.optional(
    v.pipe(
      v.string(),
      v.title('Почему'),
      fieldWhen({ not: { field: 'reason', filled: true } }),
    ),
  ),
});

/** Форма из одного набора: не больше двух из пяти. */
const PickInput = v.object({
  members: v.pipe(
    v.array(v.picklist(MEMBER_CHOICES.map((member) => member.value))),
    v.minLength(1),
    v.maxLength(2),
    v.title('Состав'),
  ),
});

const FormScreenDef = ScreenDef.define({
  name: 'form',
  label: 'Форма',
  description: 'Форма из двух полей и форма из набора.',
  reads: [],
  data: v.object({}),
  actions: {
    fill: {
      label: 'Заполнить',
      description: 'Заметка и метка.',
      input: FillInput,
    },
    pick: {
      label: 'Состав',
      description: 'Набор участников: от 1 до 2.',
      input: PickInput,
    },
    ask: {
      label: 'Спросить',
      description: 'Условное поле «Почему».',
      input: WhyInput,
    },
  },
  examples: {
    plain: {
      label: 'Форма',
      description: 'Пустая форма.',
      params: {},
      data: {},
    },
  },
});

class FormScreenCode extends ScreenCode<typeof FormScreenDef> {
  override readonly actions: Partial<ActionSteps<typeof FormScreenDef>> = {
    fill: { done: () => FormScreenDef.at({}) },
    pick: { done: () => FormScreenDef.at({}) },
    ask: { done: () => FormScreenDef.at({}) },
  };

  override async load() {
    return ok({});
  }

  override choices(name: string): FieldChoices {
    return name === 'pick' ? { members: MEMBER_CHOICES } : {};
  }
}

const FormUiModuleDef = UiModuleDef.define({
  name: 'desk',
  label: 'Стол',
  description: 'Форма из двух полей.',
  screens: [FormScreenDef],
  stories: [],
});

const FormUiSetDef = UiSetDef.define({
  name: 'formUi',
  label: 'Набор формы',
  description: 'Форма мастера для меры CH-01.',
  app: ExampleAppDef,
  modules: [FormUiModuleDef],
});

const FormAppDef = UiAppDef.define({
  name: 'formChat',
  label: 'Форма в мессенджере',
  description: 'Приложение формы теста.',
  set: FormUiSetDef,
  channel: DIALOG_CHANNEL,
  stories: [],
  entries: {
    start: {
      label: 'Форма',
      description: 'Форма с начала.',
      address: FormScreenDef.at({}),
    },
  },
});

const formViews = AppChatViews.of(FormAppDef, [
  ChatViews.of(FormUiModuleDef, [
    ScreenPresenter.for(FormScreenDef, () => 'Форма'),
  ]),
]);

const FORM_EXAMPLES = await ChatExamples.collect({
  set: FormUiSetDef,
  codes: AppCodeLoaders.ofSet(FormUiSetDef, [
    CodeLoaders.of(FormUiModuleDef, [
      CodeLoader.screen(FormScreenDef, async () => new FormScreenCode()),
    ]),
  ]),
});

const formLines = (capabilities: MessengerCapabilities) =>
  new WizardLimits(FORM_EXAMPLES).check(formViews, capabilities);

describe('WizardLimits: форма из двух полей', () => {
  test('просторные возможности — нарушений нет', () => {
    expect(formLines(EDITING)).toEqual([]);
  });

  test('поле без предела меряется худшим значением (1000 знаков, в шаге — 120): текст шага длиннее textWithOptions', () => {
    const lines = formLines(
      tight({ textWithOptions: { max: 150, unit: 'codePoint' } }),
    );

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран formUi\/desk\/form, пример plain: действие fill, шаг note: сообщение длиннее лимита textWithOptions \(\d+ из 150 codePoint\)$/,
      ),
    );
    expect(lines.some((line: string) => line.includes('шаг tag'))).toBe(false);
  });

  test('подпись «✅ Отправить» длиннее options.label — нарушение итога, шаги без нарушений', () => {
    const lines = formLines(tight({ options: labelLimit(10) }));

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран formUi\/desk\/form, пример plain: действие fill, итог: вариант 2: подпись длиннее лимита \(\d+ из 10 grapheme\)$/,
      ),
    );
    expect(lines.some((line: string) => line.includes(', шаг '))).toBe(false);
  });
});

describe('WizardLimits: пустая форма (D-UI-136)', () => {
  test('шаг условного поля, которое заполненная форма прячет, меряется на пустой: «Почему» нарушает textWithOptions', () => {
    const lines = formLines(
      tight({ textWithOptions: { max: 30, unit: 'codePoint' } }),
    );

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран formUi\/desk\/form, пример plain: действие ask, шаг why: сообщение длиннее лимита textWithOptions \(\d+ из 30 codePoint\)$/,
      ),
    );
  });
});

describe('WizardLimits: набор на пределе с длинными невыбранными (D-UI-136)', () => {
  /** Подпись кнопки в utf16: «🚫» — две единицы, «✅» — одна. */
  const utf16 = (max: number): MessengerCapabilities =>
    tight({
      options: { max: 100, label: { max, unit: 'utf16' }, ref: 64 },
    });

  test('возможности формы канала (utf16, подпись до 64): «🚫 …» длинных невыбранных в пределе — нарушений нет', () => {
    expect(formLines(utf16(64))).toEqual([]);
  });

  test('мера видит «🚫»: подпись, где «🚫 » и «…» не помещаются вовсе (utf16, до 3), — строка о невыбранном варианте набора; выбранные «✅ …» в пределе', () => {
    const lines = formLines(utf16(3));

    expect(lines).toContainEqual(
      expect.stringMatching(
        /^экран formUi\/desk\/form, пример plain: действие pick, шаг members: вариант [345]: подпись длиннее лимита \(\d+ из 3 utf16\)$/,
      ),
    );
    const variants = lines.filter((line: string) =>
      line.includes('действие pick, шаг members: вариант'),
    );
    expect(variants.some((line: string) => /вариант [12]:/.test(line))).toBe(
      false,
    );
  });
});
