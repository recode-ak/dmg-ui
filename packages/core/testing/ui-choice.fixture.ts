import * as v from 'valibot';
import { ScreenDef } from '../src/manifest/screen-def';
import { fieldLayout } from '../src/schema/field-layout';
import { fieldWhen } from '../src/schema/field-when';
import { type FieldChoices, ScreenCode } from '../src/screen/screen-code';

// Экран выбора для тестов `ScreenLogic`: множественный выбор (варианты схемы и
// кода), одиночный выбор, условное поле, раскладка и поле с `null`. Отдельно
// от `ui-form.fixture.ts`: тот экран и его тесты — про форму до выбора. Внутренний помощник
// тестов ядра.

export const ChoiceScreenDef = ScreenDef.define({
  name: 'choiceScreen',
  label: 'Экран выбора',
  description: 'Экран с действиями множественного выбора и условных полей.',
  reads: [],
  data: v.object({}),
  actions: {
    // Множественный выбор: варианты — из `picklist` схемы.
    days: {
      label: 'Дни',
      description: 'Выбор дней недели.',
      input: v.object({
        days: v.pipe(
          v.array(v.picklist(['mon', 'tue', 'wed'])),
          v.minLength(1),
          v.maxLength(2),
          v.title('Дни'),
        ),
      }),
    },
    // Массив строк: варианты даёт код экрана.
    tags: {
      label: 'Метки',
      description: 'Выбор меток, варианты — от кода.',
      input: v.object({ tags: v.pipe(v.array(v.string()), v.title('Метки')) }),
    },
    // Массив строк без вариантов — дефект кода экрана.
    bare: {
      label: 'Метки без вариантов',
      description: 'Массив строк, код вариантов не задал.',
      input: v.object({ tags: v.pipe(v.array(v.string()), v.title('Метки')) }),
    },
    // Одиночный выбор с подписями от кода.
    level: {
      label: 'Уровень',
      description: 'Одиночный выбор.',
      input: v.object({
        level: v.pipe(v.picklist(['low', 'high']), v.title('Уровень')),
      }),
    },
    // Раскладка «ряд», условное поле и поле с `null`.
    plan: {
      label: 'План',
      description: 'Условное поле, раскладка и очистка.',
      input: v.object({
        kind: v.pipe(
          v.picklist(['person', 'org']),
          v.title('Вид'),
          fieldLayout('row'),
        ),
        org: v.optional(
          v.pipe(
            v.string(),
            v.title('Организация'),
            fieldWhen({ field: 'kind', in: ['org'] }),
          ),
        ),
        nick: v.nullish(v.pipe(v.string(), v.title('Ник'))),
      }),
    },
  },
  exits: {
    closed: { label: 'Закрыто', description: 'Работа с экраном окончена.' },
  },
});

type Screen = typeof ChoiceScreenDef;

/** Код экрана выбора: варианты меток и уровня, начальные значения плана и дней. */
export class ChoiceScreenCode extends ScreenCode<Screen> {
  override choices(name: string): FieldChoices {
    if (name === 'tags') {
      return {
        tags: [
          { value: 'a', label: 'Первая' },
          { value: 'b', label: 'Вторая' },
        ],
      };
    }
    if (name === 'level') {
      return {
        level: [
          { value: 'low', label: 'Низкий' },
          { value: 'high', label: 'Высокий' },
        ],
      };
    }
    return {};
  }

  override defaults(name: string) {
    if (name === 'days') return { days: ['mon'] };
    if (name === 'plan') return { kind: 'person', nick: 'ivan' };
    return {};
  }
}
