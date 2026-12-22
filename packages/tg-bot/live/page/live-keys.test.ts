import { describe, expect, test } from 'bun:test';
import { type LiveKeyPress, type LiveKeyState, LiveKeys } from './live-keys';

const press = (over: Partial<LiveKeyPress> = {}): LiveKeyPress => ({
  key: 'Enter',
  code: 'Enter',
  ctrl: true,
  meta: false,
  shift: false,
  alt: false,
  repeat: false,
  inNote: false,
  noteEmpty: true,
  ...over,
});

const state = (over: Partial<LiveKeyState> = {}): LiveKeyState => ({
  broken: false,
  ready: true,
  running: false,
  canNext: true,
  canAccept: true,
  canRepeat: false,
  paused: false,
  done: false,
  ...over,
});

const space = { key: ' ', code: 'Space' };

describe('LiveKeys — главное действие Ctrl+Enter', () => {
  test('бот не проверен — «Бот отвечает?»', () => {
    expect(
      LiveKeys.action(press(), state({ ready: false, canNext: false })),
    ).toEqual({
      kind: 'do',
      command: 'ping',
    });
  });

  test('бот проверен — «Дальше»; Cmd на macOS — как Ctrl', () => {
    expect(LiveKeys.action(press(), state())).toEqual({
      kind: 'do',
      command: 'next',
    });
    expect(
      LiveKeys.action(press({ ctrl: false, meta: true }), state()),
    ).toEqual({
      kind: 'do',
      command: 'next',
    });
  });

  test('шаг идёт — своё сочетание, но игнор: двойного шага нет', () => {
    expect(
      LiveKeys.action(press(), state({ running: true, canNext: false })),
    ).toEqual({
      kind: 'ignore',
    });
    expect(
      LiveKeys.action(
        press({ shift: true }),
        state({ running: true, canNext: false }),
      ),
    ).toEqual({ kind: 'ignore' });
  });

  test('кейс пройден, прогон снят, разметка сменилась — недоступно с причиной', () => {
    expect(
      LiveKeys.action(press(), state({ done: true, canNext: false })),
    ).toEqual({
      kind: 'blocked',
      why: 'кейс пройден',
    });
    expect(LiveKeys.action(press(), state({ canNext: false }))).toEqual({
      kind: 'blocked',
      why: 'прогон снят',
    });
    expect(LiveKeys.action(press(), state({ broken: true }))).toEqual({
      kind: 'blocked',
      why: 'разметка web Telegram сменилась',
    });
  });

  test('Enter без Ctrl и Cmd — не своё: уходит чату', () => {
    expect(LiveKeys.action(press({ ctrl: false }), state())).toEqual({
      kind: 'none',
    });
  });
});

describe('LiveKeys — «Засчитать», повтор, свернуть', () => {
  test('Ctrl+Shift+Enter — «Засчитать»; до «Бот отвечает?» — недоступно', () => {
    expect(LiveKeys.action(press({ shift: true }), state())).toEqual({
      kind: 'do',
      command: 'accept',
    });
    expect(
      LiveKeys.action(
        press({ shift: true }),
        state({ ready: false, canNext: false }),
      ),
    ).toEqual({ kind: 'blocked', why: 'сначала «Бот отвечает?»' });
  });

  test('Ctrl+Shift+Enter на неначатом шаге — недоступно: засчитать нечего', () => {
    expect(
      LiveKeys.action(press({ shift: true }), state({ canAccept: false })),
    ).toEqual({
      kind: 'blocked',
      why: 'шаг ещё не начат — сначала «Дальше»',
    });
  });

  test('Ctrl+Alt+Enter — «весь шаг»: и у неначатого, и на паузе, и у шага из одного действия', () => {
    for (const over of [{}, { paused: true, canRepeat: true }]) {
      expect(LiveKeys.action(press({ alt: true }), state(over))).toEqual({
        kind: 'do',
        command: 'all',
      });
    }
  });

  test('Ctrl+Alt+Enter недоступен по тем же причинам, что «Дальше»', () => {
    expect(
      LiveKeys.action(
        press({ alt: true }),
        state({ done: true, canNext: false }),
      ),
    ).toEqual({ kind: 'blocked', why: 'кейс пройден' });
    expect(
      LiveKeys.action(
        press({ alt: true }),
        state({ running: true, canNext: false }),
      ),
    ).toEqual({ kind: 'ignore' });
    expect(
      LiveKeys.action(press({ alt: true }), state({ broken: true })),
    ).toEqual({ kind: 'blocked', why: 'разметка web Telegram сменилась' });
  });

  test('Ctrl+Alt+Shift+Enter — повтор сделанного действия или пути с паузы', () => {
    expect(
      LiveKeys.action(
        press({ shift: true, alt: true }),
        state({ canRepeat: true }),
      ),
    ).toEqual({ kind: 'do', command: 'repeat' });
    expect(LiveKeys.action(press({ shift: true, alt: true }), state())).toEqual(
      { kind: 'blocked', why: 'действие шага ещё не сделано' },
    );
  });

  test('Ctrl+Shift+Enter на паузе — недоступно: путь не пройден', () => {
    expect(
      LiveKeys.action(
        press({ shift: true }),
        state({ paused: true, canAccept: false }),
      ),
    ).toEqual({
      kind: 'blocked',
      why: 'путь ещё не пройден — «Дальше» или «Весь шаг»',
    });
  });

  test('Ctrl+. — свернуть и при недоступных кнопках', () => {
    expect(
      LiveKeys.action(
        press({ key: '.', code: 'Period' }),
        state({ broken: true }),
      ),
    ).toEqual({
      kind: 'do',
      command: 'fold',
    });
    expect(
      LiveKeys.action(
        press({ key: '.', code: 'Period', shift: true }),
        state(),
      ),
    ).toEqual({ kind: 'none' });
  });

  test('прочие Ctrl-сочетания — не свои', () => {
    expect(LiveKeys.action(press({ key: 'c', code: 'KeyC' }), state())).toEqual(
      {
        kind: 'none',
      },
    );
  });
});

describe('LiveKeys — замечание', () => {
  test('Ctrl+Space — в поле, в поле — обратно; с Shift или Alt — не своё', () => {
    expect(LiveKeys.action(press(space), state())).toEqual({
      kind: 'do',
      command: 'note',
    });
    expect(LiveKeys.action(press({ ...space, inNote: true }), state())).toEqual(
      {
        kind: 'do',
        command: 'back',
      },
    );
    expect(LiveKeys.action(press({ ...space, shift: true }), state())).toEqual({
      kind: 'none',
    });
    expect(LiveKeys.action(press({ ...space, alt: true }), state())).toEqual({
      kind: 'none',
    });
  });

  test('в поле Ctrl+Enter — сохранить; пустое — выйти; и при идущем шаге', () => {
    const running = state({ running: true, canNext: false });
    expect(
      LiveKeys.action(press({ inNote: true, noteEmpty: false }), running),
    ).toEqual({
      kind: 'do',
      command: 'save',
    });
    expect(LiveKeys.action(press({ inNote: true }), running)).toEqual({
      kind: 'do',
      command: 'leave',
    });
  });

  test('в поле Esc — выйти без сохранения; вне поля Esc — не своё (чату)', () => {
    const esc = { key: 'Escape', code: 'Escape', ctrl: false };
    expect(LiveKeys.action(press({ ...esc, inNote: true }), state())).toEqual({
      kind: 'do',
      command: 'leave',
    });
    expect(LiveKeys.action(press(esc), state())).toEqual({ kind: 'none' });
    expect(
      LiveKeys.action(press({ ...esc, inNote: true, alt: true }), state()),
    ).toEqual({
      kind: 'none',
    });
  });

  test('в поле Alt+↑/↓ — шаг замечания; без Alt или вне поля — не своё', () => {
    const alt = { ctrl: false, alt: true, inNote: true };
    expect(LiveKeys.action(press({ ...alt, key: 'ArrowUp' }), state())).toEqual(
      {
        kind: 'do',
        command: 'notePrev',
      },
    );
    expect(
      LiveKeys.action(press({ ...alt, key: 'ArrowDown' }), state()),
    ).toEqual({
      kind: 'do',
      command: 'noteNext',
    });
    expect(
      LiveKeys.action(press({ ...alt, key: 'ArrowUp', alt: false }), state()),
    ).toEqual({ kind: 'none' });
    expect(
      LiveKeys.action(
        press({ ...alt, key: 'ArrowUp', inNote: false }),
        state(),
      ),
    ).toEqual({ kind: 'none' });
    expect(
      LiveKeys.action(press({ ...alt, key: 'ArrowUp', shift: true }), state()),
    ).toEqual({ kind: 'none' });
  });

  test('в поле Shift+Esc и Ctrl+Esc — не свои', () => {
    const esc = { key: 'Escape', code: 'Escape', inNote: true };
    expect(
      LiveKeys.action(press({ ...esc, ctrl: false, shift: true }), state()),
    ).toEqual({
      kind: 'none',
    });
    expect(LiveKeys.action(press(esc), state())).toEqual({ kind: 'none' });
  });
});

describe('LiveKeys — автоповтор, место клавиши, края', () => {
  test('автоповтор своего сочетания — поглощён без действия; чужого — идёт дальше', () => {
    const held = { repeat: true };
    expect(LiveKeys.action(press({ ...held, shift: true }), state())).toEqual({
      kind: 'ignore',
    });
    expect(LiveKeys.action(press(held), state())).toEqual({ kind: 'ignore' });
    expect(
      LiveKeys.action(
        press({
          ...held,
          key: 'Escape',
          code: 'Escape',
          ctrl: false,
          inNote: true,
        }),
        state(),
      ),
    ).toEqual({ kind: 'ignore' });
    expect(LiveKeys.action(press({ ...held, ctrl: false }), state())).toEqual({
      kind: 'none',
    });
  });

  test('Ctrl+. — по месту клавиши: в русской раскладке «ю» на месте точки сворачивает, «.» на месте «/» — нет', () => {
    expect(
      LiveKeys.action(press({ key: 'ю', code: 'Period' }), state()),
    ).toEqual({
      kind: 'do',
      command: 'fold',
    });
    expect(
      LiveKeys.action(press({ key: '.', code: 'Slash' }), state()),
    ).toEqual({
      kind: 'none',
    });
    expect(
      LiveKeys.action(press({ key: '.', code: 'Period', alt: true }), state()),
    ).toEqual({ kind: 'none' });
  });

  test('в поле ↓ без Alt — не своё (курсор поля)', () => {
    expect(
      LiveKeys.action(
        press({
          key: 'ArrowDown',
          code: 'ArrowDown',
          ctrl: false,
          inNote: true,
        }),
        state(),
      ),
    ).toEqual({ kind: 'none' });
  });

  test('в поле Ctrl+Shift+Enter — «Засчитать», Ctrl+Alt+Enter — весь шаг, с Shift — повтор, а не сохранить', () => {
    const note = { inNote: true, noteEmpty: false };
    expect(LiveKeys.action(press({ ...note, shift: true }), state())).toEqual({
      kind: 'do',
      command: 'accept',
    });
    expect(LiveKeys.action(press({ ...note, alt: true }), state())).toEqual({
      kind: 'do',
      command: 'all',
    });
    expect(
      LiveKeys.action(
        press({ ...note, alt: true, shift: true }),
        state({ canRepeat: true }),
      ),
    ).toEqual({ kind: 'do', command: 'repeat' });
  });

  test('Ctrl+Alt+Enter до «Бот отвечает?» — недоступно, а не шаг 0', () => {
    expect(
      LiveKeys.action(
        press({ alt: true }),
        state({ ready: false, canNext: false }),
      ),
    ).toEqual({ kind: 'blocked', why: 'сначала «Бот отвечает?»' });
  });

  test('подсказка называет каждое сочетание', () => {
    for (const combo of [
      'Ctrl+Enter — дальше',
      'Ctrl+Space — замечание',
      'Ctrl+Shift+Enter — засчитать',
      'Ctrl+Alt+Enter — весь шаг',
      'Ctrl+Alt+Shift+Enter — повторить',
      'Ctrl+. — свернуть',
    ]) {
      expect(LiveKeys.HINT).toContain(combo);
    }
  });
});
