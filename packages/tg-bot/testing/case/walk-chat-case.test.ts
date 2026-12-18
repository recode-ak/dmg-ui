import { describe, expect, test } from 'bun:test';
import { STUB_PERSONS, stubWorld } from '../world/telegram-world.fixture';
import type { ChatCase, ChatStep } from './chat-case.types';

// Прогон кейса в мире на узле-заглушке: шаги исполняются по порядку,
// ожидания сверяются только по сообщениям, пришедшим или исправленным после
// шага, и ответу на нажатие; первая неудача — исключение с номером шага,
// подписью и тем, что пришло; отказ схемы и чужой человек — до первого шага.

const BORIS = STUB_PERSONS.boris.telegram;

/** Кейс «к» версии 1 из шагов. */
const kase = (...steps: ChatStep[]): ChatCase => ({
  title: 'к',
  version: 1,
  steps,
});

/** Одна строка ответа заглушки на прочий текст. */
const reply = (text: string) => `«ответ: ${text}» [Ещё] [Молча] [Сайт ↗]`;

describe('walk — шаги и итог', () => {
  test('шаги исполняются по порядку, ожидания сходятся; итог — стенограмма мира с заголовком кейса', async () => {
    const { world } = await stubWorld();

    const walked = await world.walk({
      title: 'Заглушка',
      version: 2,
      steps: [
        {
          who: 'anna',
          say: 'один',
          expect: 'ответ: один',
          expectBtn: ['Ещё', 'Сайт'],
        },
        { who: 'anna', press: 'Ещё', toast: 'нажато' },
        {
          who: 'anna',
          say: `для ${BORIS}: привет`,
          to: 'boris',
          expect: 'привет',
        },
      ],
    });

    expect(world.person('boris').last().text).toBe('привет');
    expect(walked.transcript).toBe(
      `# Заглушка, версия 2\n\n${world.transcript()}`,
    );
    expect(world.transcript()).toContain(
      '### 3. Анна пишет «для 1002: привет»',
    );
    await world.cleanup();
  });

  test('ожидание не находит старое сообщение с тем же текстом: пришедшее до шага не в счёт', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'хлеб' },
          { who: 'anna', say: 'другое', expect: 'ответ: хлеб' },
        ),
      ),
    ).rejects.toThrow(
      'ChatCase «к», шаг 2 (Анна пишет «другое»): нет «ответ: хлеб». Пришло в чат Анна: «другое» [Другое] [Глухо]',
    );
    await world.cleanup();
  });

  test('исправленное на месте после шага — в счёт: правка старого сообщения', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'один' },
        {
          who: 'anna',
          say: 'правь 1: исправлено',
          expect: 'исправлено',
          absentBtn: 'Ещё',
        },
      ),
    );

    expect(world.person('anna').lines()[0]?.text).toBe('исправлено');
    await world.cleanup();
  });

  test('неудача: пришедшее — каждое сообщение строкой «текст» [кнопки] через « | »', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(kase({ who: 'anna', say: 'дважды один', expect: 'два' })),
    ).rejects.toThrow(
      `ChatCase «к», шаг 1 (Анна пишет «дважды один»): нет «два». Пришло в чат Анна: ${reply('один')} | ${reply('один')}`,
    );
    await world.cleanup();
  });

  test('снятие кнопок прежнего места — не новый текст: текстовое ожидание его старый текст не находит; в «Пришло» — с пометкой «(кнопки сняты)» (D-UI-210)', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'хлеб' },
          { who: 'anna', say: 'кнопки 1', expect: 'ответ: хлеб' },
        ),
      ),
    ).rejects.toThrow(
      'ChatCase «к», шаг 2 (Анна пишет «кнопки 1»): нет «ответ: хлеб». Пришло в чат Анна: «ответ: хлеб» (кнопки сняты)',
    );
    await world.cleanup();
  });

  test('новые кнопки у прежнего сообщения — в «Пришло» с пометкой «(только кнопки)»', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'хлеб' },
          { who: 'anna', say: 'кнопки 1' },
          { who: 'anna', say: 'новые кнопки 1', expect: 'ответ: хлеб' },
        ),
      ),
    ).rejects.toThrow(
      'Пришло в чат Анна: «ответ: хлеб» [Ещё] [Молча] [Сайт ↗] (только кнопки)',
    );
    await world.cleanup();
  });

  test('кнопочные ожидания — по сообщениям с изменённой клавиатурой: снятые кнопки видны absentBtn', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'хлеб' },
        {
          who: 'anna',
          say: 'правь 1: исправлено',
          expect: 'исправлено',
          absentBtn: 'Ещё',
        },
      ),
    );

    expect(world.person('anna').lines()[0]?.keyboard).toEqual([]);
    await world.cleanup();
  });

  test('текст исправлен, клавиатура та же — кнопочные ожидания это сообщение не видят', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'хлеб' },
        {
          who: 'anna',
          say: 'правь с кнопками 1: новое',
          expect: 'новое',
          absentBtn: 'Ещё',
        },
      ),
    );

    expect(world.person('anna').lines()[0]?.text).toBe('новое');
    await world.cleanup();
  });

  test('первая неудача — исключение с номером шага, подписью и тем, что пришло; следующие шаги не исполнены', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'один', expect: 'нет такого' },
          { who: 'anna', say: 'два' },
        ),
      ),
    ).rejects.toThrow(
      `ChatCase «к», шаг 1 (Анна пишет «один»): нет «нет такого». Пришло в чат Анна: ${reply('один')}`,
    );
    expect(world.person('anna').lines()).toHaveLength(1);
    await world.cleanup();
  });
});

describe('walk — неудача действия', () => {
  test('press мимо живого места — исключение той же формы: кейс, номер шага, подпись, сообщение мира, пришедшее; шаг — в стенограмме', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'один' },
          { who: 'anna', press: 'Нет такой' },
          { who: 'anna', say: 'два' },
        ),
      ),
    ).rejects.toThrow(
      'ChatCase «к», шаг 2 (Анна жмёт «Нет такой»): TelegramWorld: Анна (anna): нет кнопки «Нет такой» в живом месте; есть: Ещё, Молча, Сайт. Пришло в чат Анна: ничего',
    );
    expect(world.transcript()).toEndWith(
      '### 2. Анна жмёт «Нет такой»\n- ничего не пришло',
    );
    await world.cleanup();
  });

  test('неудача действия несёт исходную ошибку в cause (D-UI-210)', async () => {
    const { world } = await stubWorld();

    const failure = await world
      .walk(kase({ who: 'anna', press: 'Нет такой' }))
      .then(
        () => undefined,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(Error);
    const cause = (failure as Error).cause;
    expect(cause).toBeInstanceOf(Error);
    expect((cause as Error).message).toBe(
      'TelegramWorld: Анна (anna): нет живого места',
    );
    expect((failure as Error).message).toContain((cause as Error).message);
    await world.cleanup();
  });

  test('pressIn без сообщения — исключение той же формы', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(kase({ who: 'anna', pressIn: ['нет', 'Ещё'] })),
    ).rejects.toThrow(
      'ChatCase «к», шаг 1 (Анна жмёт «Ещё» в сообщении с «нет»): TelegramWorld: Анна (anna): нет сообщения с «нет» и кнопкой «Ещё». Пришло в чат Анна: ничего',
    );
    await world.cleanup();
  });

  test('path: нажатие мимо в середине пути — исключение той же формы с подписью пути', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(kase({ who: 'anna', path: ['один', 'Нет такой'] })),
    ).rejects.toThrow(
      `ChatCase «к», шаг 1 (Анна идёт: «один» → «Нет такой»): TelegramWorld: Анна (anna): нет кнопки «Нет такой» в живом месте; есть: Ещё, Молча, Сайт. Пришло в чат Анна: ${reply('один')}`,
    );
    await world.cleanup();
  });
});

describe('walk — виды ожиданий', () => {
  const failures: readonly [string, ChatStep, string][] = [
    [
      'expect',
      { who: 'anna', say: 'два', expect: ['ответ', 'три'] },
      'нет «три»',
    ],
    [
      'absent',
      { who: 'anna', say: 'два', expect: 'ответ', absent: 'два' },
      'есть «два»',
    ],
    [
      'expectBtn',
      { who: 'anna', say: 'два', expectBtn: 'Нет' },
      'нет кнопки «Нет»',
    ],
    [
      'absentBtn — и кнопка-ссылка',
      { who: 'anna', say: 'два', expect: 'ответ', absentBtn: 'Сайт' },
      'есть кнопка «Сайт»',
    ],
    ['until', { who: 'anna', say: 'два', until: 'три' }, 'не дождались «три»'],
    [
      'toast',
      { who: 'anna', press: 'Ещё', toast: 'мимо' },
      'ответ на нажатие без «мимо»',
    ],
  ];

  for (const [kind, step, failure] of failures) {
    test(`${kind}: не сошлось — «${failure}» в тексте неудачи`, async () => {
      const { world } = await stubWorld();

      await expect(
        world.walk(kase({ who: 'anna', say: 'один' }, step)),
      ).rejects.toThrow(
        new RegExp(
          `^ChatCase «к», шаг 2 \\(.+\\): ${failure}\\. Пришло в чат Анна: `,
        ),
      );
      await world.cleanup();
    });
  }

  test('toast: на нажатие ответа нет — неудача «ответа на нажатие нет»', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase(
          { who: 'anna', say: 'другое' },
          { who: 'anna', press: 'Глухо', toast: 'x' },
        ),
      ),
    ).rejects.toThrow(
      'ChatCase «к», шаг 2 (Анна жмёт «Глухо»): ответа на нажатие нет. Пришло в чат Анна: ничего',
    );
    await world.cleanup();
  });

  test('toast — ответ нажатию действующего, а не адресата to', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'один' },
        { who: 'anna', press: 'Ещё', to: 'boris', toast: 'нажато' },
      ),
    );

    expect(world.person('anna').answer()).toBe('нажато: 1001:1');
    await world.cleanup();
  });

  test('to: сверяется чат адресата, а не того, кто действует', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase({
        who: 'anna',
        say: `для ${BORIS}: привет`,
        to: 'boris',
        expect: 'привет',
      }),
    );
    await expect(
      world.walk(
        kase({ who: 'anna', say: 'один', to: 'boris', expect: 'ответ' }),
      ),
    ).rejects.toThrow(
      'ChatCase «к», шаг 1 (Анна пишет «один»): нет «ответ». Пришло в чат Борис: ничего',
    );
    await world.cleanup();
  });
});

describe('walk — стенограмма прогона', () => {
  test('номера шагов — от начала прогона: шаги мира до walk не в счёт, номер сообщения — как у порта', async () => {
    const { world } = await stubWorld();
    await world.person('anna').say('ноль');

    const first = await world.walk(kase({ who: 'anna', say: 'один' }));
    const second = await world.walk(kase({ who: 'anna', say: 'два' }));

    expect(first.transcript).toBe(
      `# к, версия 1\n\n### 1. Анна пишет «один»\n- Анна ← сообщение 2:\n  «ответ: один»\n  [Ещё] [Молча]\n  [Сайт ↗]`,
    );
    expect(second.transcript).toStartWith(
      '# к, версия 1\n\n### 1. Анна пишет «два»\n- Анна ← сообщение 3:',
    );
    expect(world.transcript()).toContain('### 3. Анна пишет «два»');
    await world.cleanup();
  });
});

describe('walk — отказ до прогона', () => {
  test('кейс не по схеме — отказ схемы, ни одного шага', async () => {
    const { world } = await stubWorld();
    const bad = kase({ who: 'anna', say: 'один' }, {
      who: 'anna',
      say: () => 'два',
    } as unknown as ChatStep);

    await expect(world.walk(bad)).rejects.toThrow(
      'ChatCase: шаг 2, say: ждём строку',
    );
    expect(world.telegram.journal).toEqual([]);
    await world.cleanup();
  });

  test('who или to вне persons — отказ с номером шага, ни одного шага', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase({ who: 'anna', say: 'один' }, { who: 'vera', say: 'два' }),
      ),
    ).rejects.toThrow('ChatCase «к»: шаг 2: человека «vera» нет в persons');
    await expect(
      world.walk(kase({ who: 'anna', say: 'один', to: 'gleb' })),
    ).rejects.toThrow('ChatCase «к»: шаг 1: человека «gleb» нет в persons');
    expect(world.telegram.journal).toEqual([]);
    await world.cleanup();
  });
});

describe('walk — путь, ручной шаг, часы', () => {
  test('path: вход и нажатия живого места по очереди — один шаг стенограммы, ожидания и ответ — после всего пути; manual — действие исполнено, пометка в подписи', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        {
          who: 'anna',
          path: ['один', 'Ещё'],
          manual: 'с телефона',
          expect: 'ответ: один',
          toast: 'нажато',
        },
        { who: 'anna', say: 'два', manual: 'второй аккаунт' },
      ),
    );

    expect(world.transcript()).toBe(
      [
        '### 1. Анна идёт: «один» → «Ещё» (вручную: с телефона)\n- Анна ← сообщение 1:\n  «ответ: один»\n  [Ещё] [Молча]\n  [Сайт ↗]\n- Анна, ответ на нажатие: «нажато: 1001:1»',
        '### 2. Анна пишет «два» (вручную: второй аккаунт)\n- Анна ← сообщение 2:\n  «ответ: два»\n  [Ещё] [Молча]\n  [Сайт ↗]',
      ].join('\n\n'),
    );
    await world.cleanup();
  });

  test('pressIn: нажатие в сообщении по его тексту исполнено — ответ на нажатие сверен, шаг в стенограмме', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'один' },
        { who: 'anna', say: 'два' },
        {
          who: 'anna',
          pressIn: ['ответ: один', 'Ещё'],
          toast: 'нажато: 1001:1',
        },
      ),
    );

    expect(world.transcript()).toEndWith(
      '### 3. Анна жмёт «Ещё» в сообщении с «ответ: один»\n- Анна, ответ на нажатие: «нажато: 1001:1»',
    );
    await world.cleanup();
  });

  test('шаг часов без ожиданий и to: часы сдвинуты, чат не сверяется', async () => {
    const { world } = await stubWorld();

    await world.walk(kase({ clock: '+1d' }, { who: 'anna', say: 'один' }));

    expect(world.core.now()).toBe(world.core.time('T+1d'));
    expect(world.person('anna').last().text).toBe('ответ: один');
    await world.cleanup();
  });

  test('шаг часов: onClock зван, ожидание по to находит сообщение, отправленное после сдвига', async () => {
    const { world, journal } = await stubWorld();
    const before = world.core.now();

    await world.walk(
      kase({ clock: '+1h', to: 'anna', expect: 'часы: задание прошло' }),
    );

    expect(journal).toContain(`часы: ${before}`);
    expect(world.core.now()).toBe(world.core.time('T+1h'));
    await world.cleanup();
  });

  test('шаг часов без to, колбэк сдвига упал — неудача без «Пришло в чат»: чата у шага нет', async () => {
    const { world, built } = await stubWorld();
    for (const { app } of built) app.clockFails = true;

    const failure = await world
      .walk(kase({ clock: '+1d' }))
      .catch((error) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure.message).toBe(
      'ChatCase «к», шаг 1 (Часы +1d): колбэк сдвига упал',
    );
    expect(failure.cause.message).toBe('колбэк сдвига упал');
    await world.cleanup();
  });
});

describe('walk — подписи кнопок без эмодзи, как на панели', () => {
  test('absentBtn «Хлеб» при кнопке «🚫 Хлеб» — неудача: метку состояния кейс не различает', async () => {
    const { world } = await stubWorld();

    await expect(
      world.walk(
        kase({ who: 'anna', say: 'метки', expect: 'метки', absentBtn: 'Хлеб' }),
      ),
    ).rejects.toThrow('есть кнопка «Хлеб»');
    await world.cleanup();
  });

  test('expectBtn «✅ Анна» при кнопке «Анна» — сходится; нажатие «Хлеб» жмёт «🚫 Хлеб»; метку видит labels()', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'метки', expectBtn: '✅ Анна' },
        { who: 'anna', press: 'Хлеб' },
      ),
    );

    expect(world.person('anna').labels()).toEqual(['🚫 Хлеб', 'Анна']);
    await world.cleanup();
  });

  test('подпись только из эмодзи — точно: press «👍» при «👎», «👍» жмёт «👍»; expectBtn «👍» не сходится с «👎»', async () => {
    const { world } = await stubWorld();

    await world.walk(
      kase(
        { who: 'anna', say: 'голос', expectBtn: '👍' },
        { who: 'anna', press: '👍', toast: 'голос: up' },
      ),
    );
    await expect(
      world.walk(kase({ who: 'anna', say: 'ещё', expectBtn: '👎' })),
    ).rejects.toThrow('нет кнопки «👎»');
    await world.cleanup();
  });
});
