import { describe, expect, it } from 'bun:test';
import { Fault, faultWhen } from './fault';

describe('Fault — сбой учебного вида', () => {
  it('при показе: бросает один раз, потом показывается', () => {
    const fault = new Fault();

    expect(() => fault.check('show', false)).toThrow();
    expect(fault.check('show', false)).toBe('');
  });

  it('после показа: бросает только после нажатия и один раз', () => {
    const fault = new Fault();

    expect(fault.check('later', false)).toBe('');
    expect(() => fault.check('later', true)).toThrow();
    expect(fault.check('later', true)).toBe('');
  });

  it('повод берётся из параметров адреса', () => {
    expect(faultWhen({ when: 'show' })).toBe('show');
    expect(faultWhen({ when: 'later' })).toBe('later');
    expect(faultWhen(undefined)).toBe('later');
  });
});
