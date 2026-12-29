import { describe, expect, it } from 'bun:test';
import { profileViews } from './profile-lines';

describe('вид «Мой профиль»', () => {
  const shown = profileViews.find('app/profile/profileSummary')?.show(
    {
      active: true,
      sections: [{ plug: 'tasks', texts: { title: '📋 Мои задачи' } }],
    },
    {},
  );

  it('«Закрыть» не рисует, заголовок раздела — без эмодзи', () => {
    expect(shown?.omit).toContain('close');
    expect(shown?.items?.rows.map((row) => row.title)).toEqual(['Мои задачи']);
  });
});
