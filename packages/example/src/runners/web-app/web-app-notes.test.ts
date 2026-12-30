import { describe, expect, it } from 'bun:test';
import { ExampleWebAppUiAppDef } from './example-web-app.ui-app';
import { webAppNotes } from './web-app-notes';

describe('слова уведомлений web-приложения', () => {
  // Проверка, которую берёт себе продукт: забытое уведомление — отказ UI-06.
  it('у каждого уведомления приложения есть слова', () => {
    expect(() => webAppNotes(ExampleWebAppUiAppDef)).not.toThrow();
  });
});
