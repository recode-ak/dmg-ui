import { describe, expect, test } from 'bun:test';
import { ok, Trace, UserCaller } from 'dmg-core';
import { testUuid } from 'dmg-core/testing';
import type { ExampleUser } from 'dmg-core/testing/example';
import { EXAMPLE_PEOPLE } from '../common/example-people.const';
import { ExampleCallers } from './example-callers';

const trace = Trace.fromRequest({ channel: { name: 'web' } }, () => {});
const anna = EXAMPLE_PEOPLE[0]?.uuid ?? '';

const callers = () => {
  const asked: string[] = [];
  const wrapped = new ExampleCallers({
    resolve: async (uuid) => {
      asked.push(uuid);
      return ok(new UserCaller<ExampleUser>({ uuid, hasRole: () => false }));
    },
  });
  const resolved = async (uuid: string) => {
    const res = await wrapped.resolve(uuid, trace);
    if (!res.ok) throw new Error('вызывающий не разрешён');
    return res.value;
  };
  return { wrapped, asked, resolved };
};

describe('ExampleCallers', () => {
  test('не человек примера — гость, ядро не спрашивают', async () => {
    const c = callers();

    const caller = await c.resolved(testUuid(77));

    expect(caller.kind).toBe('guest');
    expect(c.asked).toEqual([]);
  });

  test('право admin появляется и снимается', async () => {
    const c = callers();
    const admin = async () =>
      (await c.resolved(anna)).subject()?.hasRole('admin');

    expect(await admin()).toBe(false);
    c.wrapped.setAdmin(anna, true);
    expect(await admin()).toBe(true);
    c.wrapped.setAdmin(anna, false);
    expect(await admin()).toBe(false);
  });
});
