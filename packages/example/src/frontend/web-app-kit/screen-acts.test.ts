import { describe, expect, it } from 'bun:test';
import type { ModuleSendOutcome, PageForm } from 'dmg-ui/web-ui';
import { sendForm } from './screen-acts';

const sent = async (outcome: ModuleSendOutcome | undefined) => {
  const calls: string[] = [];
  const element = {
    querySelector: (selector: string) => ({
      focus: () => calls.push(`focus ${selector}`),
    }),
  } as unknown as Element;
  await sendForm(
    { send: async () => outcome },
    {} as PageForm,
    element,
    async () => calls.push('drawn'),
  );
  return calls;
};

describe('sendForm — отправка формы экрана', () => {
  it('форма не готова — фокус в первое поле с замечанием, после отрисовки', async () => {
    expect(await sent({ kind: 'incomplete' })).toEqual([
      'drawn',
      'focus [aria-invalid="true"]',
    ]);
  });

  it('нажатие не принято — фокус на месте', async () => {
    expect(await sent(undefined)).toEqual([]);
  });
});
