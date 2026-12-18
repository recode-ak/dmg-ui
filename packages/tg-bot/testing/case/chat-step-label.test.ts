import { describe, expect, test } from 'bun:test';
import { STUB_PERSONS, stubWorld } from '../world/telegram-world.fixture';
import type { ChatStep } from './chat-case.types';
import { ChatStepLabel } from './chat-step-label';

// Подпись шага одна у мира и панели: панель зовёт `ChatStepLabel.of`, мир
// пишет те же подписи частями — заголовки стенограммы прогона.

describe('подпись шага', () => {
  test('каждый вид шага: подпись панели — заголовок шага стенограммы мира', async () => {
    const steps: ChatStep[] = [
      { who: 'anna', say: 'один' },
      { who: 'anna', press: 'Ещё' },
      { who: 'anna', pressIn: ['один', 'Молча'] },
      { who: 'anna', path: ['два', 'Ещё'] },
      { who: 'boris', say: 'три', manual: 'с телефона' },
      { clock: '+1h' },
    ];
    const { world } = await stubWorld();

    const { transcript } = await world.walk({ title: 'к', version: 1, steps });

    const headings = [...transcript.matchAll(/^### \d+\. (.+)$/gm)].map(
      (match) => match[1],
    );
    expect(headings).toEqual(
      steps.map((step) =>
        ChatStepLabel.of(
          step,
          step.who === undefined ? '' : STUB_PERSONS[step.who as 'anna'].name,
        ),
      ),
    );
    expect(headings).toEqual([
      'Анна пишет «один»',
      'Анна жмёт «Ещё»',
      'Анна жмёт «Молча» в сообщении с «один»',
      'Анна идёт: «два» → «Ещё»',
      'Борис пишет «три» (вручную: с телефона)',
      'Часы +1h',
    ]);
    await world.cleanup();
  });
});
