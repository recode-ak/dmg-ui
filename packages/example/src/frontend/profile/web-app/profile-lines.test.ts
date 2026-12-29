import { describe, expect, it } from 'bun:test';
import { profileViews } from './profile-lines';

describe('вид «Мой профиль»', () => {
  const views = profileViews(() => 'Анна', { accountSection: 'card' });
  const shown = views.find('app/profile/profileSummary')?.show(
    {
      userId: 'u-1',
      active: true,
      sections: [
        {
          plug: 'tasksSection',
          texts: { title: '📋 Мои задачи', lines: ['Открытых задач: 2'] },
          variants: [
            { action: 'tasksSection.completeAll' },
            { action: 'tasksSection.add' },
          ],
        },
        {
          plug: 'accountSection',
          texts: { title: '👤 Учётная запись' },
          variants: [
            { action: 'accountSection.card' },
            { action: 'accountSection.page' },
          ],
        },
      ],
    },
    {},
  );

  it('заголовок — имя, под ним состояние учётной записи', () => {
    expect([shown?.title, shown?.below]).toEqual([
      'Анна',
      'Учётная запись активна',
    ]);
    expect(shown?.facts).toBeUndefined();
  });

  it('раздел — строкой: название без эмодзи, сведения и действия вклада', () => {
    expect(shown?.items?.rows[0]).toEqual({
      title: 'Мои задачи',
      detail: 'Открытых задач: 2',
      forms: ['tasksSection.completeAll', 'tasksSection.add'],
    });
  });

  it('раздел, который открывают: вариант — название, ссылки не рисуются', () => {
    expect(shown?.items?.rows[1]).toEqual({
      title: 'Учётная запись',
      forms: [],
      opens: 'accountSection.card',
    });
    expect(shown?.omit).toEqual(
      expect.arrayContaining(['close', 'accountSection.page']),
    );
  });
});
