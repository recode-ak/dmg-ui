import { describe, expect, test } from 'bun:test';
import { Trace } from 'dmg-core';
import { PageTraces } from './page-traces';

// След операции вкладки: ключ запроса — из генератора вкладки или готовый
// ключ формы (черновик одной отправки: повтор после обрыва идёт с тем же).

const CHANNEL = 'dmg-ui-pages';

const tracesOf = () => {
  const issued: string[] = [];
  let n = 0;
  const traces = new PageTraces(() => {
    n += 1;
    issued.push(`r-${n}`);
    return `r-${n}`;
  }, CHANNEL);
  return { traces, issued };
};

const traceOf = (requestId: string) =>
  Trace.fromRequest({ requestId, channel: { name: CHANNEL } }).toJSON();

describe('PageTraces.next', () => {
  test('без ключа — новый из генератора на каждый вызов', () => {
    const { traces } = tracesOf();

    expect(traces.next()).toEqual(traceOf('r-1'));
    expect(traces.next()).toEqual(traceOf('r-2'));
  });

  test('с ключом формы — след с этим ключом, генератор не зовётся', () => {
    const { traces, issued } = tracesOf();

    expect(traces.next('draft-1')).toEqual(traceOf('draft-1'));
    expect(traces.next('draft-1')).toEqual(traceOf('draft-1'));
    expect(issued).toEqual([]);
  });

  test('ключ формы не сбивает счёт генератора', () => {
    const { traces } = tracesOf();

    traces.next();
    traces.next('draft-2');

    expect(traces.next()).toEqual(traceOf('r-2'));
  });
});
