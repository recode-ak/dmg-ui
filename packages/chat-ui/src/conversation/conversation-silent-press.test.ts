import { describe, expect, test } from 'bun:test';
import { CoreErrors, ErrorDef, err, ok } from 'dmg-core';
import { MemoryMessenger } from '../../testing';
import { EDITING_CAPABILITIES } from '../../testing/messengers/memory-messenger.const';
import {
  CHECKED,
  CompleteTaskUcDef,
  DENIED,
  DONE,
  HallScreenDef,
  KEPT,
  LESSON,
  NOT_REREAD,
  PEER,
  PRESS,
  type Scene,
  SILENCE,
  STALE,
  sceneOf,
  TASK,
  UNSURE,
} from '../../testing/silent-lesson.fixture';
import { PlainText } from '../message/plain-text';
import { WIZARD_TEXTS } from '../wizard/wizard.const';
import { CONVERSATION_TEXTS } from './conversation.const';

/** «Выполнено», сервис молчит, экран перечитать не вышло. */
const silent = async (label = 'Выполнено') => {
  const s = sceneOf();
  await s.enter();
  const before = s.labels();
  s.silence();
  await s.press(label);
  if (label === 'Запустить') await s.press('Да');
  return { s, before };
};

const PRESSES: readonly [string, (s: Scene) => Promise<void>][] = [
  ['та же кнопка', (s) => s.press('Выполнено')],
  ['другое дело', (s) => s.press('Пропустить')],
  ['дело с вопросом', (s) => s.press('Запустить')],
  ['дело с полями', (s) => s.press('Заметка')],
  ['локальное', (s) => s.press('Свернуть')],
  ['текст основному', (s) => s.text('слово')],
];

describe('Дело без ответа и чтение без ответа — прежний экран', () => {
  test.each(['Выполнено', 'Запустить'])(
    '«%s»: вид и кнопки прежние, слова об исходе один раз',
    async (label) => {
      const { s, before } = await silent(label);

      expect(s.body()).toBe(KEPT);
      expect(s.labels()).toEqual(before);
      expect(s.world.loads).toBe(2);
      expect(s.runs()).toBe(1);
    },
  );

  test.each(PRESSES)(
    'сервис молчит, %s: дело не ушло, экран на месте',
    async (_n, press) => {
      const { s } = await silent();
      const from = s.mark();

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.said(from)).toEqual([NOT_REREAD]);
      expect(s.body()).toBe(KEPT);
      expect(s.world.loads).toBe(3);
    },
  );

  test.each(PRESSES)(
    'сервис ответил, %s: свежий экран, дело не ушло',
    async (_n, press) => {
      const { s } = await silent();
      s.recover('выполнен');

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('выполнен')}`);
    },
  );

  test('дело исполнилось, а вид прежний: первое нажатие проверяет, второе — уже решение человека', async () => {
    const { s } = await silent();
    s.recover();

    await s.press('Выполнено');
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);

    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('второй тап, посланный до ответа, дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.silence();
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('сервис ожил сам, вид тот же: пометка снята, слова об исходе остались, нажатие исполняет', async () => {
    const { s } = await silent();
    s.recover();

    await s.tick();

    expect(s.body()).toBe(`${UNSURE}\n\n${LESSON('не выполнен')}`);
    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('сервис ожил сам, вид другой: свежий экран без прежних слов', async () => {
    const { s } = await silent();
    s.recover('выполнен');

    await s.emit('e-1');

    expect(s.body()).toBe(LESSON('выполнен'));
  });

  test('повторы кончились — ничего нового не прислано, нажатие проверяет', async () => {
    const { s } = await silent();
    const shows = s.shows();
    while (await s.tick()) {}

    expect(s.shows()).toBe(shows);
    await s.press('Выполнено');
    expect(s.runs()).toBe(1);
  });

  test('определённый отказ чтения встаёт вместо вида', async () => {
    const { s } = await silent();
    s.refuseReads(DENIED);

    await s.press('Выполнено');

    expect(s.runs()).toBe(1);
    expect(s.body()).not.toContain('Урок');
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });

  test('перезапуск бота, вид тот же: нажатие проверяет, а не исполняет', async () => {
    const { s } = await silent();
    s.recover();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
    await next.press('Выполнено');
    expect(next.runs()).toBe(1);
  });

  test('перезапуск бота, сервис всё ещё молчит: дело не ушло', async () => {
    const { s } = await silent();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());
    const from = next.mark();

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
  });

  test('мастер: «Закрыть ввод» при молчании — прежний экран, дело с полями заново не открыто', async () => {
    const s = sceneOf();
    await s.enter();
    const before = s.labels();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.closeYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.inputUnsure}\n\n${PRESS}\n\n${LESSON('не выполнен')}`,
    );
    expect(s.labels()).toEqual(before);
    await s.press('Заметка');
    expect(s.runs()).toBe(1);
    expect(s.labels()).toEqual(before);
  });

  test('мастер жив под сомнением: повтор отправки прежним ключом', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    await s.emit('e-1');
    await s.press(WIZARD_TEXTS.send);

    const ids = s.kit.ucs.calls.map(
      (call) => JSON.stringify(call).match(/form-\d+/)?.[0],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(1);
  });

  test('второй тап до ответа, чтение удалось сразу: дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('мессенджер не правит: оживший экран — новым сообщением, пометки нет', async () => {
    const s = sceneOf(
      { mark: 'не выполнен', loads: 0, calls: [] },
      MemoryMessenger.windowed(() => 0),
    );
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const shows = s.shows();
    s.recover();

    await s.tick();

    expect(s.shows()).toBe(shows + 1);
    expect(s.body()).toBe(`${UNSURE}\n\n${LESSON('не выполнен')}`);
    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('нажатие, пока ядро повторяет чтение, ждёт его, а не читает следом', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    let open = () => {};
    s.world.gate = new Promise((resolve) => {
      open = resolve;
    });
    s.kit.clock.tick();
    const pressed = s.pressRef(ref);
    await Bun.sleep(5);
    open();
    await pressed;

    expect(s.world.loads).toBe(3);
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(KEPT);
  });

  test('представление упало на свежих данных — выход «Повторить», причина сказана', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, () => {
      s.world.mark = 'сломан';
      return err(ErrorDef.serialize(SILENCE));
    });

    await expect(s.press('Выполнено')).rejects.toThrow('render-mark');

    expect(s.body()).toBe(`${UNSURE}\n\nВнутренняя ошибка`);
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });
});

/** Дело исполнено, экран перечитать не вышло. */
const succeeded = async (label = 'Выполнено') => {
  const s = sceneOf();
  await s.enter();
  const before = s.labels();
  s.world.failure = SILENCE;
  s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
  await s.press(label);
  if (label === 'Запустить') await s.press('Да');
  return { s, before };
};
const HINTED = (lead: string) =>
  `${lead}\n\n${PRESS}\n\n${LESSON('не выполнен')}`;

describe('Дело удалось, экран не прочитан', () => {
  test.each([
    ['Выполнено', DONE, 1],
    ['Запустить', DONE, 1],
    ['Оценить', 'Оценка принята.', 0],
  ] as const)(
    '«%s»: слова об успехе, прежний вид, одно чтение',
    async (label, lead, runs) => {
      const { s, before } = await succeeded(label);

      expect(s.body()).toBe(HINTED(lead));
      expect(s.labels()).toEqual(before);
      expect(s.world.loads).toBe(2);
      expect(s.runs()).toBe(runs);
    },
  );

  test.each(PRESSES)('сервис молчит, %s: дело не ушло', async (_n, press) => {
    const { s } = await succeeded();
    const from = s.mark();

    await press(s);

    expect(s.runs()).toBe(1);
    expect(s.world.calls).toEqual([]);
    expect(s.said(from)).toEqual([NOT_REREAD]);
    expect(s.body()).toBe(HINTED(DONE));
  });

  test.each(PRESSES)(
    'сервис ответил, %s: свежий экран без «Проверь»',
    async (_n, press) => {
      const { s } = await succeeded();
      s.recover('выполнен');

      await press(s);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${STALE}\n\n${LESSON('выполнен')}`);
    },
  );

  test('сервис ожил сам, вид тот же: слова об успехе остались, строка о нажатии ушла', async () => {
    const { s } = await succeeded();
    s.recover();

    await s.tick();

    expect(s.body()).toBe(`${DONE}\n\n${LESSON('не выполнен')}`);
  });

  test('второй тап до ответа дела не повторяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('чтение удалось — слов «Готово.» нет', async () => {
    const s = sceneOf();
    await s.enter();
    s.recover('выполнен');

    await s.press('Выполнено');

    expect(s.body()).toBe(LESSON('выполнен'));
  });

  test('доступ отобран делом — отказ вместо вида, как был', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    s.refuseReads(DENIED);

    await s.press('Выполнено');

    expect(s.body()).not.toContain('Урок');
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });

  test('мастер снят: прежний вид, кнопка дела с полями проверяет', async () => {
    const s = sceneOf();
    await s.enter();
    const before = s.labels();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));

    await s.press(WIZARD_TEXTS.send);

    expect(s.body()).toBe(HINTED(DONE));
    expect(s.conversation.snapshot().draft).toBeUndefined();
    await s.press('Заметка');
    expect(s.labels()).toEqual(before);
    expect(s.runs()).toBe(1);
  });

  test('перезапуск бота: нажатие показывает, а не исполняет', async () => {
    const { s } = await succeeded();
    s.recover();
    const next = sceneOf(s.world, s.messenger, s.conversation.snapshot());

    await next.press('Выполнено');

    expect(next.runs()).toBe(0);
    expect(next.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });
});

const CONFLICT = CoreErrors.VERSION_CONFLICT.make({
  aggregate: 'Task',
  uuid: TASK,
});

describe('Конфликт версий, экран не прочитан', () => {
  test('без мастера: прежний вид, нажатие проверяет', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));

    await s.press('Выполнено');
    expect(s.body()).toBe(HINTED('Данные изменились'));
    await s.press('Выполнено');

    expect(s.runs()).toBe(1);
  });

  test('с мастером: ввод и шаг на месте, после ответа отправка уходит', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    const from = s.mark();
    await s.press(WIZARD_TEXTS.send);
    expect(s.said(from)[0]).toBe(NOT_REREAD);
    expect(s.labels()).toContain(WIZARD_TEXTS.send);

    s.recover();
    await s.press(WIZARD_TEXTS.send);

    expect(s.runs()).toBe(2);
    expect(s.body()).toBe(LESSON('не выполнен'));
  });
});

const OLD_BUTTONS = [
  'Выполнено',
  'Пропустить',
  'Запустить',
  'Заметка',
  'Свернуть',
];

describe('Слова и гонка', () => {
  test.each(OLD_BUTTONS)(
    'ожил сам, вид тот же, прежняя кнопка «%s»: показ, а не дело',
    async (label) => {
      const { s, before } = await silent();
      const ref = s.refOf(label);
      s.recover();
      await s.tick();

      await s.pressRef(ref);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
      expect(s.labels()).toEqual(before);
    },
  );

  test.each(OLD_BUTTONS)(
    'нажатие «%s» одновременно с оживлением: показ, а не дело',
    async (label) => {
      const { s } = await silent();
      const ref = s.refOf(label);
      s.recover();

      await Promise.all([s.tick(), s.pressRef(ref)]);

      expect(s.runs()).toBe(1);
      expect(s.world.calls).toEqual([]);
      expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
    },
  );

  test('ожил и снова замолчал, прежняя кнопка: «обновился» над пометкой не сказано', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();
    s.world.failure = SILENCE;
    await s.emit('e-1');

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(
      `Эта кнопка устарела.\n\n${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('ожил сам после удачного дела, прежняя кнопка: показ, а не дело', async () => {
    const { s } = await succeeded();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
  });

  test('ожил и ещё раз перечитан по событию: прежняя кнопка всё ещё показывает', async () => {
    const { s } = await silent();
    const ref = s.refOf('Выполнено');
    s.recover();
    await s.tick();
    await s.emit('e-1');
    await s.emit('e-2');

    await s.pressRef(ref);
    expect(s.runs()).toBe(1);

    await s.press('Выполнено');
    expect(s.runs()).toBe(2);
  });

  test('ожил сам, кнопка нового показа исполняет', async () => {
    const { s } = await silent();
    s.recover();
    await s.tick();

    await s.press('Выполнено');

    expect(s.runs()).toBe(2);
  });

  test('второй тап до ответа: слова об исходе не потеряны', async () => {
    const s = sceneOf();
    await s.enter();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Выполнено');

    await Promise.all([s.pressRef(ref), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('«Экран обновился. Проверь…» в следующие показы не переезжает', async () => {
    const { s } = await silent();
    s.recover();
    await s.press('Выполнено');
    expect(s.body()).toContain(CHECKED);
    s.world.failure = SILENCE;
    await s.emit('e-1');
    while (await s.tick()) {}

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('обычный несвежий вид: прежняя пометка, о нажатии ни слова', async () => {
    const s = sceneOf();
    await s.enter();
    s.world.failure = SILENCE;
    await s.emit('e-1');
    while (await s.tick()) {}

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('свой текст экрана остаётся как есть, под ним — строка о нажатии', async () => {
    const own = 'Полис не отвечает.';
    const s = sceneOf(
      undefined,
      undefined,
      undefined,
      { SERVICE_UNAVAILABLE: own },
      'chat',
    );
    await s.enter('chat');
    s.silence();

    await s.press('Отметить');

    expect(s.body()).toBe(HINTED(own));
  });

  test('«Ещё» под сомнением: читает заново, слова о деле на месте', async () => {
    const s = sceneOf(
      undefined,
      MemoryMessenger.windowed(() => 0),
    );
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const loads = s.world.loads;

    await s.press('Ещё');

    expect(s.world.loads).toBe(loads + 1);
    expect(s.body()).toBe(KEPT);
  });

  test('действие с переходом под сомнением проверяет, а не уводит', async () => {
    const { s } = await silent();

    await s.press('К списку');

    expect(s.body()).toBe(KEPT);
    s.recover();
    await s.press('К списку');
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('«Назад» и команда справки под сомнением не проверяют', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'hall');
    await s.enter('hall');
    await s.press('К уроку');
    s.silence();
    await s.press('Выполнено');
    const { loads } = s.world;
    const back = s.refOf('Назад');
    await s.signal({ kind: 'help' });
    expect(s.world.loads).toBe(loads);

    await s.pressRef(back);

    expect(s.world.loads).toBe(loads);
    expect(s.body()).toBe('Список');
  });

  test('«Закрыть ввод», когда экран уже ожил: о неизвестном исходе сказано', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    await s.press(WIZARD_TEXTS.send);

    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.closeYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.inputUnsure}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('ввод без отправки: «Ввод отменён.»', async () => {
    const s = sceneOf();
    await s.enter();
    await s.press('Заметка');
    await s.text('слово');
    await s.press(WIZARD_TEXTS.cancel);
    await s.press(WIZARD_TEXTS.cancelYes);

    expect(s.body()).toBe(
      `${CONVERSATION_TEXTS.cancelled}\n\n${LESSON('не выполнен')}`,
    );
  });
});

/** Разговор: «Отметить», сервис молчит, экран перечитать не вышло. */
const silentTalk = async () => {
  const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
  await s.enter('chat');
  s.silence();
  await s.press('Отметить');
  return s;
};

describe('Разговор под сомнением', () => {
  test('вопрос текстом при молчании не уходит', async () => {
    const s = await silentTalk();

    await s.text('вопрос');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(KEPT);
  });

  test('вопрос текстом при ответившем сервисе показывает экран и не уходит', async () => {
    const s = await silentTalk();
    s.recover();

    await s.text('вопрос');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('позднее нажатие, пока проверяется вопрос: дело не ушло', async () => {
    const s = await silentTalk();
    const ref = s.refOf('Отметить');
    s.recover();

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('позднее нажатие, а вопрос кончился неизвестным исходом: дело не ушло', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
    await s.enter('chat');
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(SILENCE)));
    const ref = s.refOf('Отметить');

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(1);
  });

  test('позднее нажатие без сомнения повторяется на новом виде, как было', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'chat');
    await s.enter('chat');
    s.recover();
    const ref = s.refOf('Отметить');

    await Promise.all([s.text('вопрос'), s.pressRef(ref)]);

    expect(s.runs()).toBe(2);
  });
});

describe('Действие вместо «Назад» под сомнением', () => {
  const stepped = async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();
    await s.press('Выполнено');
    return s;
  };
  const WAYS: readonly [string, (s: Scene) => Promise<void>][] = [
    ['кнопкой', (s) => s.press('К прошлому')],
    ['сигналом «назад»', (s) => s.signal({ kind: 'back' })],
  ];

  test.each(WAYS)('%s: сначала проверка, дело — следующим', async (_n, go) => {
    const s = await stepped();

    await go(s);
    s.recover();
    await go(s);

    expect(s.world.calls).toEqual([]);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
    await go(s);
    expect(s.world.calls).toEqual(['previous']);
  });
});

describe('Под сомнением: прочие виды и мессенджеры', () => {
  test('конфликт на повторе отправки: прежние кнопки экрана показывают, а не исполняют', async () => {
    const s = sceneOf();
    await s.enter();
    const ref = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    s.silence();
    await s.press(WIZARD_TEXTS.send);
    s.recover();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    await s.press(WIZARD_TEXTS.send);

    await s.pressRef(ref);

    expect(s.runs()).toBe(2);
  });

  test('мессенджер без ответа на нажатие: о неудачной проверке — сообщением', async () => {
    const { pressAnswer: _, ...capabilities } = EDITING_CAPABILITIES;
    const s = sceneOf(undefined, new MemoryMessenger({ capabilities }));
    await s.enter();
    s.silence();
    await s.press('Выполнено');
    const ref = s.refOf('Выполнено');
    const from = s.mark();

    await s.pressRef(ref);

    expect(s.runs()).toBe(1);
    expect(s.said(from)).toEqual([NOT_REREAD]);
    s.recover();
    await s.pressRef(ref);
    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(`${CHECKED}\n\n${LESSON('не выполнен')}`);
  });

  test('экран без кнопок действия: прежняя пометка, о нажатии ни слова', async () => {
    const s = sceneOf(
      { mark: 'не выполнен', loads: 0, calls: [], bare: true },
      undefined,
      undefined,
      undefined,
      'chat',
    );
    await s.enter('chat');
    s.silence();

    await s.text('вопрос');

    expect(s.messenger.chat(PEER).at(-1)?.message.options).toEqual([]);
    expect(
      PlainText.of(s.messenger.chat(PEER).at(-1)?.message.text ?? []),
    ).toBe(
      `${UNSURE}\n\n${CONVERSATION_TEXTS.behind}\n\n${LESSON('не выполнен')}`,
    );
  });

  test('проверка показала вид, на котором представление падает, — выход «Повторить»', async () => {
    const { s } = await silent();
    s.recover('сломан');

    await expect(s.press('Выполнено')).rejects.toThrow('render-mark');

    expect(s.runs()).toBe(1);
    expect(s.labels()).toEqual(['Повторить', 'В начало']);
  });
});

test('слова сомнения — дословно', () => {
  expect([
    PRESS,
    NOT_REREAD,
    CHECKED,
    DONE,
    CONVERSATION_TEXTS.inputUnsure,
  ]).toEqual([
    'Данные могли устареть. Нажми кнопку действия — покажу, как сейчас.',
    'Обновить экран не удалось. Попробуй позже.',
    'Экран обновился. Проверь, прежде чем повторить.',
    'Готово.',
    'Ввод закрыт. Записалось ли, неизвестно.',
  ]);
});

/** Последняя по времени кнопка с подписью `label`, где бы она ни была показана. */
const latest = (messenger: MemoryMessenger, label: string): string => {
  const ref = messenger.journal
    .flatMap((item) =>
      item.op === 'sent' || item.op === 'edited' ? item.message.options : [],
    )
    .findLast((option) => option.label === label)?.ref;
  if (ref === undefined) throw new Error(`нет «${label}»`);
  return ref;
};

/** Перезапуск бота из снимка; сервис отвечает. */
const reborn = (s: Scene, home: 'start' | 'step' = 'start') => {
  const next = sceneOf(
    s.world,
    s.messenger,
    JSON.parse(JSON.stringify(s.conversation.snapshot())),
    undefined,
    home,
  );
  next.recover();
  return next;
};

describe('Перезапуск на шаге мастера под сомнением', () => {
  test.each([
    ['исход неизвестен', false],
    ['дело удалось, чтение молчит', true],
  ] as const)('%s: прежние кнопки дела не повторяют', async (_n, succeeded) => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    s.silence();
    if (succeeded) s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.pressRef(first);
    const doubted = latest(s.messenger, 'Выполнено');
    // Шаг мастера снова перед человеком.
    await s.text('метка');
    expect(s.runs()).toBe(1);
    s.recover();

    for (const ref of [first, doubted]) {
      const next = reborn(s);
      await next.pressRef(ref);
      expect(next.runs()).toBe(0);
    }

    // Ввод цел: «Отправить» сначала показывает шаг заново, потом отправляет.
    const send = latest(s.messenger, WIZARD_TEXTS.send);
    const next = reborn(s);
    await next.pressRef(send);
    expect(next.runs()).toBe(0);
    await next.press(WIZARD_TEXTS.send);
    expect(next.runs()).toBe(1);
  });
});

describe('«Готово.» — только когда дело точно сделано', () => {
  const unread = async (home: 'start' | 'chat' | 'step', label: string) => {
    const s = sceneOf(undefined, undefined, undefined, undefined, home);
    await s.enter(home);
    s.world.failure = SILENCE;
    s.kit.ucs.answer(CompleteTaskUcDef, ok({}));
    await s.press(label);
    return s;
  };
  const DATA = `${PRESS}\n\n${LESSON('не выполнен')}`;

  test('отказ, показанный кодом экрана на своём же адресе, — не «Готово.»', async () => {
    const s = sceneOf(undefined, undefined, undefined, undefined, 'step');
    await s.enter('step');
    s.silence();

    await s.press('Доложить');

    expect(s.runs()).toBe(1);
    expect(s.body()).toBe(DATA);
  });

  test('у экрана есть `catches` — удачу от показанного отказа не отличить', async () => {
    const s = await unread('chat', 'Отметить');

    expect(s.body()).toBe(DATA);
  });

  test('действие без вызова: дела не было', async () => {
    const s = await unread('start', 'Пропустить');

    expect(s.world.calls).toEqual(['skip']);
    expect(s.body()).toBe(DATA);
  });
});

describe('Дело с переходом удалось, а контекст не собрался', () => {
  test.each([
    ['переход', 'start', 'К списку'],
    ['выход', 'step', 'Завершить'],
  ] as const)(
    '%s: прежняя кнопка сначала проверяет',
    async (_n, home, label) => {
      const s = sceneOf(undefined, undefined, undefined, undefined, home);
      await s.enter(home);
      s.recover();
      s.world.broken = true;
      const ref = s.refOf(label);
      await expect(s.pressRef(ref)).rejects.toThrow('ctx-mark');

      await s.pressRef(ref);

      expect(s.runs()).toBe(1);
      expect(s.body()).toBe(`${STALE}\n\n${LESSON('не выполнен')}`);
    },
  );
});

describe('Защиты от второго вызова', () => {
  const launched = (s: Scene) =>
    s.kit.ucs.calls.map(
      (call) => /0000000000(a\d)/.exec(JSON.stringify(call))?.[1],
    );

  test('конфликт версий на мастере после неизвестного исхода: старая кнопка не исполняет', async () => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    s.silence();
    await s.pressRef(first);
    await s.text('метка');
    s.recover();
    s.kit.ucs.answer(CompleteTaskUcDef, err(ErrorDef.serialize(CONFLICT)));
    await s.press(WIZARD_TEXTS.send);
    s.recover();

    await s.pressRef(first);

    expect(launched(s)).toEqual(['a1', 'a3']);
  });

  test('проверка переводит черновик: «Отправить» срабатывает с первого раза', async () => {
    const s = sceneOf();
    await s.enter();
    const first = s.refOf('Выполнено');
    await s.press('Заметка');
    await s.text('слово');
    await s.text('метка');
    const send = s.refOf(WIZARD_TEXTS.send);
    s.silence();
    await s.pressRef(first);
    s.recover();
    await s.pressRef(first);

    await s.pressRef(send);

    expect(launched(s)).toEqual(['a1', 'a3']);
  });
});
