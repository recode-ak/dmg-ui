import { describe, expect, it } from 'bun:test';
import { ReleaseWatch } from './release-watch';
import type { WhoAmI } from './who-am-i';

const me = (release: string): WhoAmI => ({
  kind: 'answer',
  who: 'guest',
  release,
});

const watch = () => {
  const calls: string[] = [];
  const made = new ReleaseWatch(() => calls.push('outdated'));
  return { made, calls };
};

describe('ReleaseWatch — вышел ли новый выпуск', () => {
  it('первый ответ задаёт выпуск страницы; тот же молчит', () => {
    const { made, calls } = watch();

    made.see(me('a'));
    made.see(me('a'));

    expect(calls).toEqual([]);
  });

  it('другой выпуск — сообщить один раз', () => {
    const { made, calls } = watch();

    made.see(me('a'));
    made.see(me('b'));
    made.see(me('b'));

    expect(calls).toEqual(['outdated']);
  });

  it('нет ответа — не выпуск', () => {
    const { made, calls } = watch();

    made.see({ kind: 'unreachable' });
    made.see(me('a'));
    made.see({ kind: 'broken' });

    expect(calls).toEqual([]);
  });
});
