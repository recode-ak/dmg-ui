import { F, ok } from 'dmg-core';
import {
  CompleteTaskUcDef,
  CreateTaskUcDef,
  type ExampleUser,
  TaskErrors,
} from 'dmg-core/testing/example';
import {
  type ActionSteps,
  AppCodeLoaders,
  CodeLoader,
  CodeLoaders,
  type DataOf,
  type FieldValues,
  ScreenCode,
  ScreenDef,
  ScreenRuntime,
} from 'dmg-ui';
import { TASK_A } from 'dmg-ui/example';
import * as v from 'valibot';
import { MemoryUiObserver } from './memory-ui-observer';
import { UiScene } from './ui-arch';
import { RuntimeKit, StubRefreshPort, StubUcPort } from './ui-runtime.fixture';

// Сцена форм для тестов ядра формы: один экран с действиями-формами —
// создание с умолчанием, правка с версией и секретом, перехват ошибки с полем.
// Внутренний помощник тестов ядра.

/** Секрет правки: значение, которое код отдаёт в `defaults`; в виде его быть не должно. */
export const OLD_SECRET = 'старый-секрет-0451';

/** Персональные данные правки (`F.sensitive`): в поле подставляются как обычное значение. */
export const OLD_CONTACT = 'ivan@example.org';

/** Версия записи, которую код экрана называет началом правки. */
export const FORM_VERSION = 7;

export const FormScreenDef = ScreenDef.define({
  name: 'formScreen',
  label: 'Экран форм',
  description: 'Экран с действиями-формами.',
  reads: [],
  data: v.object({ title: v.string(), version: v.number() }),
  actions: {
    // Создание с умолчанием; `TASK_TOO_MANY_OPEN` привязана к полю `title`.
    create: {
      label: 'Создать',
      description: 'Создание задачи.',
      input: v.object({ title: F.string('Название') }),
      uc: CreateTaskUcDef,
    },
    // Тот же UC, но в его входе нет поля `title`: привязка к нему не действует.
    createNote: {
      label: 'Создать по заметке',
      description: 'Создание задачи по заметке.',
      input: v.object({ note: F.string('Заметка') }),
      uc: CreateTaskUcDef,
    },
    // Правка: секрет необязателен — оставить прежний.
    save: {
      label: 'Сохранить',
      description: 'Правка задачи.',
      input: v.object({
        title: F.string('Название'),
        token: v.optional(F.secret(v.string())),
      }),
    },
    // Персональные данные: обычное поле формы, в лог не идут (F.sensitive).
    contact: {
      label: 'Сохранить контакт',
      description: 'Правка контакта.',
      input: v.object({
        contact: v.optional(F.sensitive(v.string())),
      }),
    },
    // Ошибка `TASK_ALREADY_DONE` перехвачена без поля.
    complete: {
      label: 'Выполнить',
      description: 'Выполнение задачи.',
      uc: CompleteTaskUcDef,
    },
    // Секрет под проверкой схемы: её сообщение не повторяет значение.
    key: {
      label: 'Сохранить по ключу',
      description: 'Сохранение по ключу доступа.',
      input: v.object({
        key: v.pipe(F.secret(v.string()), v.regex(/^[A-Z0-9]{8}$/)),
      }),
    },
  },
  exits: {
    closed: { label: 'Закрыто', description: 'Работа с формой окончена.' },
  },
  catches: [
    { error: TaskErrors.TOO_MANY_OPEN, field: 'title' },
    TaskErrors.ALREADY_DONE,
  ],
});

type Screen = typeof FormScreenDef;

/** Код экрана форм; `caught` записывает коды перехваченных отказов. */
export class FormScreenCode extends ScreenCode<Screen, ExampleUser> {
  readonly caught: string[] = [];

  override readonly actions: Partial<ActionSteps<Screen, ExampleUser>> = {
    create: {
      done: () => FormScreenDef.exits.closed.with(),
      caught: (_, error) => {
        this.caught.push(error.code);
        return FormScreenDef.exits.closed.with();
      },
    },
    // Поля `title` во входе нет: привязка не действует, отказ уходит в `caught`.
    createNote: {
      command: ({ input }) => ({ title: input.note }),
      done: () => FormScreenDef.exits.closed.with(),
      caught: (_, error) => {
        this.caught.push(error.code);
        return FormScreenDef.exits.closed.with();
      },
    },
    save: { done: () => FormScreenDef.exits.closed.with() },
    key: { done: () => FormScreenDef.exits.closed.with() },
    contact: { done: () => FormScreenDef.exits.closed.with() },
    complete: {
      command: () => ({ taskId: TASK_A }),
      done: () => FormScreenDef.exits.closed.with(),
    },
  };

  override async load() {
    return ok({ title: 'Хлеб', version: FORM_VERSION });
  }

  override defaults(name: string, data: DataOf<Screen>): FieldValues {
    if (name === 'create') return { title: 'Новая' };
    if (name === 'save') return { title: data.title, token: OLD_SECRET };
    if (name === 'contact') return { contact: OLD_CONTACT };
    return {};
  }

  override editing(
    name: string,
    data: DataOf<Screen>,
  ): { readonly version?: number } | undefined {
    return name === 'save' ? { version: data.version } : undefined;
  }
}

const scene = new UiScene({ screens: [FormScreenDef] });

/** Исполнитель сцены форм на заглушках портов. */
export class FormKit {
  readonly ucs = new StubUcPort();
  readonly runtime: ScreenRuntime;

  constructor(code: FormScreenCode = new FormScreenCode()) {
    const codes = AppCodeLoaders.ofSet(scene.set, [
      CodeLoaders.of(scene.module, [
        CodeLoader.screen(FormScreenDef, async () => code),
      ]),
    ]);
    this.runtime = new ScreenRuntime({
      set: scene.set,
      codes,
      ucs: this.ucs,
      refresh: new StubRefreshPort(),
      observer: new MemoryUiObserver(),
    });
  }

  /** Экземпляр экрана форм. */
  open() {
    return this.runtime.open(FormScreenDef.at({}), RuntimeKit.options());
  }
}
