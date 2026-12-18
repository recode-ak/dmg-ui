import type { ChatCase } from 'dmg-ui/tg-bot/testing';

/**
 * Кейс бота продукта из рецепта (docs/guides/bot-recipe.md): Анна зовёт
 * Бориса, Борис идёт, Анна просит напомнить, сутки спустя — напоминание.
 * Один кейс идёт в мире (`world.walk`) и на панели (`liveWalk`).
 */
export const callCase: ChatCase = {
  title: 'Позвать и напомнить',
  version: 1,
  steps: [
    { who: 'anna', say: '/start', expectBtn: 'Борис', absentBtn: 'Анна' },
    {
      who: 'anna',
      press: 'Борис',
      toast: 'Зову: Борис',
      to: 'boris',
      expect: 'Анна зовёт',
      expectBtn: 'Иду',
    },
    { who: 'boris', press: 'Иду', to: 'anna', expect: 'Борис идёт' },
    {
      who: 'anna',
      pressIn: ['Кого позвать?', 'Напомнить завтра'],
      toast: 'Напомню через сутки',
    },
    { clock: '+1d', to: 'anna', expect: 'Напоминание' },
  ],
};
