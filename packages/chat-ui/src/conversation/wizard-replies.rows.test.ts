import { describe, expect, test } from 'bun:test';
import { ActionInput, type Choice, fieldLayout, InputForm } from 'dmg-ui';
import * as v from 'valibot';
import { MemoryMessenger } from '../../testing';
import {
  ADDRESS,
  counter,
  createForm,
  fieldsOf,
  jumpForm,
  PLACE,
  target,
} from '../../testing/wizard-form.fixture';
import type { Message, MessageOption } from '../message/message.types';
import { MessageRows } from '../message/message-rows';
import type { MessengerCapabilities } from '../messenger/messenger.types';
import { VIEW_TEXTS } from '../view/view.const';
import { Wizard } from '../wizard/wizard';
import { NAV_ROW, WIZARD_ROWS, WIZARD_TEXTS } from '../wizard/wizard.const';
import type { RefIssuer } from './conversation.types';
import { WizardReplies } from './wizard-replies';

// Ключи рядов в сообщениях мастера (D-UI-137): навигация шага, итога,
// подтверждения отмены и продолжения — ряд `nav`; варианты шкалы
// (`fieldLayout('row')`) — ряд `choices`; «Ещё» и варианты без раскладки —
// без ключа. Подписи и порядок кнопок закрыты снимками `wizard-replies.test.ts`.
// Здесь — только ключ `row`. Резка навигации по `NAV_ROW` проверена через
// третий параметр конструктора `WizardReplies` (рычаг без правки константы).

const { prev, next, clear, cancel, send } = WIZARD_TEXTS;

/** Кнопка отключена: подпись с пометкой `🚫`. */
const off = (label: string) => `${VIEW_TEXTS.disabledMark} ${label}`;

const EDITING = MemoryMessenger.editing().capabilities;

/** Выдаватель ссылок-заглушек: ряд ставит мастер, а не выдаватель. */
const issuer = (): RefIssuer => {
  let n = 0;
  return {
    option: (label, _target, accent): MessageOption => {
      n += 1;
      return {
        ref: `r${n}`,
        label,
        ...(accent === undefined ? {} : { accent }),
      };
    },
  };
};

const replies = (capabilities: MessengerCapabilities = EDITING) =>
  new WizardReplies(issuer(), capabilities);

/** Ключи рядов по подписям в порядке сообщения: подпись → ключ или `undefined`. */
const rowsOf = (message: Message): [string, string | undefined][] =>
  message.options.map((one) => [one.label, one.row]);

/** Ключи нужных кнопок по подписям. */
const rowOf = (message: Message, label: string): string | undefined => {
  const found = message.options.find((one) => one.label === label);
  if (found === undefined) {
    throw new Error(
      `нет кнопки «${label}»: ${message.options.map((o) => o.label).join(' | ')}`,
    );
  }
  return found.row;
};

/** «Заявка» на первом шаге: «Название», ничего не введено. */
const atTitle = (): Wizard =>
  Wizard.start(3, 2, ADDRESS, target('create'), createForm());

/** «Заявка» на шаге «Название» после «Пред.»: значение введено, «Очистить» есть. */
const atTitleFilled = (): Wizard => {
  const wizard = atTitle();
  wizard.answer('Помыть полы');
  wizard.prev();
  return wizard;
};

/** «Заявка» на итоге: все поля введены. */
const atSummary = (): Wizard => {
  const wizard = atTitle();
  wizard.answer('Помыть полы');
  wizard.choose('priority', 'urgent');
  wizard.form().enter('days', ['mon', 'wed']);
  wizard.next();
  wizard.answer('12.12.2026 09:30');
  wizard.answer('Позвонить');
  return wizard;
};

/** Пять оценок; значения и подписи — цифры. */
const SCALE: readonly Choice[] = ['1', '2', '3', '4', '5'].map((value) => ({
  value,
  label: value,
}));

const RATE = new ActionInput(
  v.object({
    title: v.pipe(v.string(), v.nonEmpty(), v.title('Название')),
    scale: v.pipe(
      v.picklist(['1', '2', '3', '4', '5']),
      v.title('Оценка'),
      fieldLayout('row'),
    ),
    kind: v.pipe(v.picklist(['a', 'b']), v.title('Вид')),
  }),
);

/** «Оценка»: название, шкала с раскладкой «ряд» и выбор без раскладки. */
const rateForm = (): InputForm =>
  InputForm.of(RATE, {
    fields: fieldsOf(RATE, {
      choices: {
        scale: SCALE,
        kind: [
          { value: 'a', label: 'Первый' },
          { value: 'b', label: 'Второй' },
        ],
      },
    }),
    requestIds: counter(),
  });

/** Шаг «Оценка»: название введено. */
const atScale = (): Wizard => {
  const wizard = Wizard.start(3, 2, ADDRESS, target('rate'), rateForm());
  wizard.answer('Хлеб');
  return wizard;
};

describe('Мастер — ключи рядов: навигация', () => {
  test('шаг без значения: «Пред.», «След.», «Отмена» — один ряд навигации', () => {
    const message = replies().step(atTitle(), PLACE);

    expect(rowsOf(message)).toEqual([
      [off(prev), WIZARD_ROWS.nav],
      [off(next), WIZARD_ROWS.nav],
      [cancel, WIZARD_ROWS.nav],
    ]);
  });

  test('шаг со значением: «Очистить» между «След.» и «Отменой» — тот же ряд из четырёх', () => {
    const message = replies().step(atTitleFilled(), PLACE);

    expect(rowsOf(message)).toEqual([
      [off(prev), WIZARD_ROWS.nav],
      [next, WIZARD_ROWS.nav],
      [clear, WIZARD_ROWS.nav],
      [cancel, WIZARD_ROWS.nav],
    ]);
  });

  test('итог: «Пред.», «Отправить», «Отмена» — один ряд навигации', () => {
    const message = replies().step(atSummary(), PLACE);

    expect(rowsOf(message)).toEqual([
      [prev, WIZARD_ROWS.nav],
      [send, WIZARD_ROWS.nav],
      [cancel, WIZARD_ROWS.nav],
    ]);
  });

  test('подтверждение отмены: «Отменить» и «Продолжить ввод» — один ряд навигации', () => {
    const message = replies().cancelConfirm(atTitleFilled());

    expect(rowsOf(message)).toEqual([
      [WIZARD_TEXTS.cancelYes, WIZARD_ROWS.nav],
      [WIZARD_TEXTS.resume, WIZARD_ROWS.nav],
    ]);
  });

  test('отложенный ввод: «Продолжить ввод» и «Начать заново» — один ряд навигации', () => {
    const message = replies().unfinished(atTitleFilled(), 'Заявка');

    expect(rowsOf(message)).toEqual([
      [WIZARD_TEXTS.resume, WIZARD_ROWS.nav],
      [WIZARD_TEXTS.restart, WIZARD_ROWS.nav],
    ]);
  });

  test('единственное поле формы: «След.» и «Отмена» — один ряд навигации', () => {
    const wizard = Wizard.start(3, 2, ADDRESS, target('jumpTo'), jumpForm());

    expect(rowsOf(replies().step(wizard, PLACE))).toEqual([
      [off(next), WIZARD_ROWS.nav],
      [cancel, WIZARD_ROWS.nav],
    ]);
  });

  test('ряд навигации виден через MessageRows одной строкой', () => {
    const message = replies().step(atTitleFilled(), PLACE);

    expect(MessageRows.of(message.options).map((row) => row.length)).toEqual([
      4,
    ]);
  });
});

describe('Мастер — ключи рядов: NAV_ROW', () => {
  test('кнопок навигации в ряду по умолчанию — четыре: полный шаг в один ряд', () => {
    expect(NAV_ROW).toBe(4);
  });

  test('NAV_ROW = 2: четыре кнопки — два ряда по две, ключи nav и nav2', () => {
    const message = new WizardReplies(issuer(), EDITING, 2).step(
      atTitleFilled(),
      PLACE,
    );

    expect(rowsOf(message)).toEqual([
      [off(prev), WIZARD_ROWS.nav],
      [next, WIZARD_ROWS.nav],
      [clear, `${WIZARD_ROWS.nav}2`],
      [cancel, `${WIZARD_ROWS.nav}2`],
    ]);
    expect(MessageRows.of(message.options).map((row) => row.length)).toEqual([
      2, 2,
    ]);
  });

  test('NAV_ROW = 2: три кнопки — ряд из двух и ряд из одной', () => {
    const message = new WizardReplies(issuer(), EDITING, 2).step(
      atTitle(),
      PLACE,
    );

    expect(rowsOf(message)).toEqual([
      [off(prev), WIZARD_ROWS.nav],
      [off(next), WIZARD_ROWS.nav],
      [cancel, `${WIZARD_ROWS.nav}2`],
    ]);
  });

  test('NAV_ROW = 2: подтверждение отмены из двух кнопок — один ряд', () => {
    const message = new WizardReplies(issuer(), EDITING, 2).cancelConfirm(
      atTitleFilled(),
    );

    expect(rowsOf(message).map(([, row]) => row)).toEqual([
      WIZARD_ROWS.nav,
      WIZARD_ROWS.nav,
    ]);
  });

  test('NAV_ROW = 1: каждая кнопка навигации — свой ряд: nav, nav2, nav3, nav4', () => {
    const message = new WizardReplies(issuer(), EDITING, 1).step(
      atTitleFilled(),
      PLACE,
    );

    expect(rowsOf(message).map(([, row]) => row)).toEqual([
      WIZARD_ROWS.nav,
      `${WIZARD_ROWS.nav}2`,
      `${WIZARD_ROWS.nav}3`,
      `${WIZARD_ROWS.nav}4`,
    ]);
  });

  test('резка не меняет порядок и число кнопок навигации', () => {
    const whole = replies().step(atTitleFilled(), PLACE);
    const cut = new WizardReplies(issuer(), EDITING, 2).step(
      atTitleFilled(),
      PLACE,
    );

    expect(cut.options.map((one) => one.label)).toEqual(
      whole.options.map((one) => one.label),
    );
  });
});

describe('Мастер — ключи рядов: варианты поля', () => {
  test('шкала с раскладкой «ряд»: все варианты — ряд choices, навигация — ряд nav', () => {
    const message = replies().step(atScale(), PLACE);

    expect(rowsOf(message)).toEqual([
      ['1', WIZARD_ROWS.choices],
      ['2', WIZARD_ROWS.choices],
      ['3', WIZARD_ROWS.choices],
      ['4', WIZARD_ROWS.choices],
      ['5', WIZARD_ROWS.choices],
      [prev, WIZARD_ROWS.nav],
      [off(next), WIZARD_ROWS.nav],
      [cancel, WIZARD_ROWS.nav],
    ]);
  });

  test('ключи рядов варианта и навигации различаются: шкала и навигация — две строки', () => {
    expect(WIZARD_ROWS.choices).not.toBe(WIZARD_ROWS.nav);
    const message = replies().step(atScale(), PLACE);

    expect(MessageRows.of(message.options).map((row) => row.length)).toEqual([
      5, 3,
    ]);
  });

  test('выбранное значение шкалы: подпись с «✅», ключ ряда прежний', () => {
    const wizard = atScale();
    wizard.form().enter('scale', '4');

    const message = replies().step(wizard, PLACE);

    expect(rowOf(message, '✅ 4')).toBe(WIZARD_ROWS.choices);
  });

  test('выбор без раскладки «ряд»: варианты без ключа — своя строка каждый', () => {
    const wizard = atScale();
    wizard.choose('scale', '4');

    const message = replies().step(wizard, PLACE);

    expect(rowOf(message, 'Первый')).toBeUndefined();
    expect(rowOf(message, 'Второй')).toBeUndefined();
    expect(rowOf(message, cancel)).toBe(WIZARD_ROWS.nav);
  });

  test('шкала не помещается: на странице часть вариантов в ряду choices, «Ещё» — без ключа', () => {
    const narrow: MessengerCapabilities = {
      ...EDITING,
      options: { ...EDITING.options, max: 7 },
    };

    const message = replies(narrow).step(atScale(), PLACE);

    const more = message.options.find((one) => one.label === VIEW_TEXTS.more);
    expect(more).toBeDefined();
    expect(more?.row).toBeUndefined();
    const shown = message.options.filter(
      (one) => one.row === WIZARD_ROWS.choices,
    );
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(SCALE.length);
    expect(shown.map((one) => one.label)).toEqual(
      SCALE.slice(0, shown.length).map((one) => one.label),
    );
  });

  test('варианты номерами в тексте (кнопок нет): ключа choices ни у кого нет', () => {
    const tiny: MessengerCapabilities = {
      ...EDITING,
      options: { ...EDITING.options, max: 4 },
    };

    const message = replies(tiny).step(atScale(), PLACE);

    expect(
      message.options.filter((one) => one.row === WIZARD_ROWS.choices),
    ).toEqual([]);
  });

  test('«Ещё» вида и навигация шага: «Ещё» своей строкой, навигация — ряд nav', () => {
    const narrow: MessengerCapabilities = {
      ...EDITING,
      options: { ...EDITING.options, max: 7 },
    };

    const message = replies(narrow).step(atScale(), PLACE);

    expect(rowOf(message, cancel)).toBe(WIZARD_ROWS.nav);
    expect(rowOf(message, VIEW_TEXTS.more)).toBeUndefined();
  });
});
