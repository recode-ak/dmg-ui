import { describe, expect, test } from 'bun:test';
import type {
  ActionModel,
  FormModel,
  RowBlockModel,
  RowButtonModel,
  ScreenBody,
  ScreenControls,
  TaskRowModel,
} from '../../../frontend/web-kit/region-model.types';
import { BodyFreeze } from './body-freeze';

// Заморозка тела при занятой области: после `freeze` ни одного включённого
// управления — на каждом виде тела. Виды перебираются по записи
// `Record<ScreenBody['kind'], …>`: новый вид тела без образца не
// компилируется, а признак управления, которого заморозка не гасит, ловит
// обход всего тела. Ссылки остаются как есть (D-UI-168).

/** Признаки «управление включено» в моделях тела. */
const SWITCHES = [
  'enabled',
  'available',
  'selectable',
  'openable',
  'draggable',
  'dropEnabled',
] as const;

/** Пути включённого управления: признак из `SWITCHES` со значением `true` где угодно в теле. */
const switchedOn = (value: unknown, path = 'body'): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      switchedOn(item, `${path}[${index}]`),
    );
  }
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    (SWITCHES as readonly string[]).includes(key) && item === true
      ? [`${path}.${key}`]
      : switchedOn(item, `${path}.${key}`),
  );
};

const action: ActionModel = { name: 'go', label: 'Перейти', enabled: true };

const form: FormModel = {
  kind: 'action',
  name: 'create',
  label: 'Создать',
  available: true,
  enabled: true,
  primary: true,
  fields: [],
  issues: [],
  shape: 'create',
};

const button: RowButtonModel = {
  action: 'complete',
  label: 'Выполнить',
  key: 'k1',
  input: { taskId: 'k1' },
  enabled: true,
};

const block: RowBlockModel = { list: 'tasks', rows: [[button]] };

const row: TaskRowModel = {
  uuid: 'u1',
  title: 'Хлеб',
  done: false,
  selected: false,
  selectable: true,
  openable: true,
  buttons: [button],
};

const links = [{ label: 'Сайт', href: 'https://example.org' }];

const controls: ScreenControls = {
  actions: [action],
  forms: [form],
  links,
  blocks: [block],
};

/** Тело каждого вида со всем управлением включённым. */
const BODIES: Record<ScreenBody['kind'], ScreenBody> = {
  list: { kind: 'list', ...controls, rows: [row] },
  card: {
    kind: 'card',
    ...controls,
    uuid: 'u1',
    title: 'Хлеб',
    done: false,
    draggable: true,
    zone: 'waiting',
    dropEnabled: true,
  },
  assigned: { kind: 'assigned', actions: [action], links, rows: [row] },
  user: { kind: 'user', links, userId: 'user-1', status: 'В сети' },
  profile: {
    kind: 'profile',
    userId: 'user-1',
    status: 'В сети',
    sections: [
      {
        plug: 'todo',
        lines: ['Задачи'],
        actions: [action],
        forms: [form],
        links,
      },
    ],
  },
  menu: { kind: 'menu', ...controls },
};

describe('BodyFreeze — заморозка тела занятой области', () => {
  test.each(Object.entries(BODIES))(
    '%s: после заморозки ни одного включённого управления',
    (_kind, body) => {
      const frozen = new BodyFreeze().freeze(body);

      expect(switchedOn(frozen)).toEqual([]);
    },
  );

  test.each(Object.entries(BODIES).filter(([kind]) => kind !== 'user'))(
    '%s: образец несёт включённое управление — обход его видит',
    (_kind, body) => {
      expect(switchedOn(body).length).toBeGreaterThan(0);
    },
  );

  test('menu: кнопки, формы и блоки заморожены, ссылки и подписи — как были', () => {
    const frozen = new BodyFreeze().freeze(BODIES.menu);

    expect(frozen).toEqual({
      kind: 'menu',
      actions: [{ ...action, enabled: false }],
      forms: [{ ...form, enabled: false, available: false }],
      links,
      blocks: [
        {
          list: 'tasks',
          rows: [[{ ...button, enabled: false }]],
        },
      ],
    });
  });

  test('user: своего управления нет — тело как было', () => {
    expect(new BodyFreeze().freeze(BODIES.user)).toEqual(BODIES.user);
  });
});
