import { describe, expect, it } from 'bun:test';
import { ManualPageClock } from 'dmg-ui/web-ui/testing';
import { LinkPress, type LinkState, TRYING_MS } from './link-press';

/** `answers` — что вернёт следующий `now()`; `seen` — все состояния по порядку. */
const press = () => {
  const clock = new ManualPageClock();
  const answers = { now: true };
  const link = new LinkPress({ now: () => answers.now, clock });
  const seen: LinkState[] = [];
  link.state.subscribe((state) => seen.push(state));
  return { link, clock, answers, seen };
};

describe('LinkPress — что сказать о нажатии без связи', () => {
  it('сначала тихо; подписчик получает текущее сразу', () => {
    const { seen, link } = press();

    expect(seen).toEqual(['quiet']);
    expect(link.state.get()).toBe('quiet');
  });

  it('now() взял попытку — trying', () => {
    const { link } = press();

    link.press(false);

    expect(link.state.get()).toBe('trying');
  });

  it('now() отказал — тихо остаётся тихо, unsent сменяется на quiet', () => {
    const { link, answers } = press();
    answers.now = false;
    link.press(true);
    expect(link.state.get()).toBe('quiet');

    answers.now = true;
    link.press(true);
    link.linked();
    answers.now = false;
    link.press(false);

    expect(link.state.get()).toBe('quiet');
  });

  it('now() отказал — trying и failed не трогаются', () => {
    const { link, answers, clock } = press();
    link.press(false);
    answers.now = false;
    link.press(false);
    expect(link.state.get()).toBe('trying');

    link.failed();
    clock.advance(TRYING_MS);
    link.press(false);

    expect(link.state.get()).toBe('failed');
  });

  it('отказ через 10 мс виден через TRYING_MS от нажатия, не раньше', () => {
    const { link, clock } = press();
    link.press(false);
    clock.advance(10);

    link.failed();
    link.failed();
    clock.advance(TRYING_MS - 11);
    expect(link.state.get()).toBe('trying');
    clock.advance(1);

    expect(link.state.get()).toBe('failed');
    expect(clock.pending()).toEqual([]);
  });

  it('отказ позже TRYING_MS — failed сразу', () => {
    const { link, clock } = press();
    link.press(false);
    clock.advance(TRYING_MS + 500);

    link.failed();

    expect(link.state.get()).toBe('failed');
  });

  it('отказ попытки по расписанию без нажатия слов не меняет', () => {
    const { link, seen } = press();

    link.failed();

    expect(seen).toEqual(['quiet']);
  });

  it('из failed новое нажатие — снова trying', () => {
    const { link, clock } = press();
    link.press(false);
    clock.advance(TRYING_MS);
    link.failed();

    link.press(false);

    expect(link.state.get()).toBe('trying');
  });

  it('нажатие снимает ещё не показанный отказ прежней попытки', () => {
    const { link, clock } = press();
    link.press(false);
    link.failed();

    link.press(false);
    clock.advance(TRYING_MS * 2);

    expect(link.state.get()).toBe('trying');
  });

  it('связь вернулась после действия — unsent, даже если потом нажат раздел', () => {
    const { link } = press();
    link.press(true);
    link.press(false);

    link.linked();

    expect(link.state.get()).toBe('unsent');
  });

  it('связь мигнула ещё раз без нажатий — напоминание на месте', () => {
    const { link } = press();
    link.press(true);
    link.linked();

    link.linked();

    expect(link.state.get()).toBe('unsent');
  });

  it('между обрывами нажат раздел без связи — после возврата напоминание на месте', () => {
    const { link } = press();
    link.press(true);
    link.linked();
    link.press(false);
    expect(link.state.get()).toBe('trying');

    link.linked();

    expect(link.state.get()).toBe('unsent');
  });

  it('напоминание прочитано нажатием при связи — после нового обрыва тихо', () => {
    const { link, answers } = press();
    link.press(true);
    link.linked();
    answers.now = false;
    link.press(false);
    answers.now = true;
    link.press(false);

    link.linked();

    expect(link.state.get()).toBe('quiet');
  });

  it('действие при now() = false не запоминается', () => {
    const { link, answers } = press();
    answers.now = false;
    link.press(true);

    link.linked();

    expect(link.state.get()).toBe('quiet');
  });

  it('связь вернулась раньше отказа — таймер снят', () => {
    const { link, clock } = press();
    link.press(false);
    link.failed();

    link.linked();
    clock.advance(TRYING_MS);

    expect(link.state.get()).toBe('quiet');
    expect(clock.pending()).toEqual([]);
  });

  it('повтор того же состояния подписчику не шлётся; отписка идемпотентна', () => {
    const { link, seen } = press();
    const other: LinkState[] = [];
    const stop = link.state.subscribe((state) => other.push(state));
    link.press(false);
    link.press(false);
    stop();
    stop();

    link.linked();

    expect(seen).toEqual(['quiet', 'trying', 'quiet']);
    expect(other).toEqual(['quiet', 'trying']);
  });
});
