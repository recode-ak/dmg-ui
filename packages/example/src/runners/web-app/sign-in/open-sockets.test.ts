import { describe, expect, it } from 'bun:test';
import { OpenSockets } from './open-sockets';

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
