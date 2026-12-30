import { describe, expect, it } from 'bun:test';
import { OpenSockets, REPLACED_CLOSE_MS } from './open-sockets';
import { hashOf } from './person-passes';

/** Как у Bun: `close` зовёт обработчик закрытия прямо внутри вызова. */
const socket = (sockets: OpenSockets, pass: string) => {
  const one = {
    closed: 0,
    close: () => {
      one.closed += 1;
      sockets.delete(pass, one);
    },
  };
  sockets.add(pass, one);
  return one;
};

describe('OpenSockets', () => {
  it('закрывает все сокеты пропуска и только их', () => {
    const sockets = new OpenSockets();
    const first = socket(sockets, 'a');
    const second = socket(sockets, 'a');
    const other = socket(sockets, 'b');

    sockets.close('a');

    expect([first.closed, second.closed, other.closed]).toEqual([1, 1, 0]);
    expect(sockets.passes()).toEqual(['b']);
  });

  it('обходит копию: набор, меняющийся по ходу, обхода не ломает', () => {
    const sockets = new OpenSockets();
    const late: { closed: number }[] = [];
    let chain = 0;
    const one = {
      close: () => {
        sockets.delete('a', one);
        // Переподключение прямо из закрытия в обход не попадает.
        if (chain++ < 5) late.push(socket(sockets, 'a'));
      },
    };
    sockets.add('a', one);

    sockets.close('a');

    expect(late.map((added) => added.closed)).toEqual([0]);
  });

  it('незнакомый пропуск — без действия; пустого набора не остаётся', () => {
    const sockets = new OpenSockets();
    const one = socket(sockets, 'a');

    sockets.close('нет такого');
    sockets.delete('a', one);
    sockets.delete('a', one);

    expect(one.closed).toBe(0);
    expect(sockets.passes()).toEqual([]);
  });
});

describe('OpenSockets.closeReplaced', () => {
  it('через срок закрывает сокеты пропуска с этим отпечатком и только их', async () => {
    const sockets = new OpenSockets();
    const old = socket(sockets, 'a');
    const other = socket(sockets, 'b');

    sockets.closeReplaced(hashOf('a'));
    await Bun.sleep(REPLACED_CLOSE_MS / 2);
    const early = old.closed;
    await Bun.sleep(REPLACED_CLOSE_MS);

    expect([early, old.closed, other.closed]).toEqual([0, 1, 0]);
  }, 10_000);

  it('stop() снимает ждущие сроки и новых не заводит', async () => {
    const sockets = new OpenSockets();
    const one = socket(sockets, 'a');

    sockets.closeReplaced(hashOf('a'));
    sockets.stop();
    sockets.closeReplaced(hashOf('a'));
    await Bun.sleep(REPLACED_CLOSE_MS + 200);

    expect(one.closed).toBe(0);
  }, 10_000);
});
