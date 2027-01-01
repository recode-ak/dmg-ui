import { describe, expect, test } from 'bun:test';
import { UiScene } from '../../testing/ui-arch';
import { AppScreens } from './app-screens';

const first = UiScene.screen('first');
const second = UiScene.screen('second');
const door = UiScene.screen('door');
const foreign = UiScene.screen('foreign');

describe('AppScreens — экраны приложения', () => {
  test('экраны сторис приложения и входов, каждый раз; чужие не входят', () => {
    const own = UiScene.story('own', [first, second]);
    const again = UiScene.story('again', [second]);
    const other = UiScene.story('other', [foreign]);
    const { app } = new UiScene({
      screens: [first, second, door, foreign],
      stories: [own, again, other],
      appStories: [own, again],
      entries: { start: UiScene.entry(door) },
    });

    expect(AppScreens.of(app)).toEqual([first, second, door]);
  });
});
