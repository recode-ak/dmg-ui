import { describe, expect, it } from 'bun:test';
import { useTempDir } from 'dmg-core/testing';
import { type ModuleGiven, ModulePages, PageMemoryDrafts } from 'dmg-ui/web-ui';
import { screenModel } from '../../../frontend/web-app-kit/screen-model';
import { ScreenSession } from '../../../frontend/web-app-kit/screen-session';
import { ExampleUiSetDef, TodoUiModuleDef } from '../../../platform/ui';
import {
  exampleWorld,
  openTab,
  settle,
  TOKEN_ANNA,
} from '../../web/testing/example-world';

// Виджеты форм задач на настоящих Def и настоящем клиенте; виду экрана они
// не нужны — поля даёт форма.

const tmp = useTempDir('example-web-app-widgets-');

const given = (region: 'main' | 'side') =>
  ({
    app: {},
    at: { kind: 'page', region, href: '/' },
    kept: {},
  }) as unknown as ModuleGiven;

/**
 * Страницы модуля задач: список в `main`; `card` открывает карточку первой
 * задачи — она встаёт в `side`.
 */
const opened = async () => {
  const world = exampleWorld(tmp().path);
  const tab = await openTab(world, TOKEN_ANNA, 'w', (fault) => {
    throw fault.error;
  });
  const drafts = { store: new PageMemoryDrafts(), owner: () => 'anna' };
  const pageOf = (region: 'main' | 'side', kept = drafts) =>
    new ModulePages(tab.client, TodoUiModuleDef, {
      set: ExampleUiSetDef,
      faults: (error) => {
        throw error;
      },
      drafts: kept,
    }).of(given(region));
  const page = pageOf('main');
  const side = pageOf('side');
  await tab.client.route('/');
  await settle(world, tab);
  const model = (of = page) =>
    screenModel(ScreenSession.of(of).source.get(), () => undefined);
  const form = (name: string, of = page) => {
    const found = model(of).forms.find((candidate) => candidate.name === name);
    if (found === undefined) throw new Error(`нет формы ${name}`);
    return found;
  };
  const card = async () => {
    const create = page.source
      .get()
      .forms.forms.find((candidate) => candidate.name === 'create');
    if (create === undefined) throw new Error('нет формы create');
    create.form?.enter('title', 'Хлеб');
    await page.send(create);
    await settle(world, tab);
    const open = page.source
      .get()
      .forms.rows[0]?.rows[0]?.find((button) => button.action === 'open');
    if (open === undefined) throw new Error('нет строки');
    await page.press(open);
    await settle(world, tab);
  };
  /** Как после перезагрузки: записи те же, живых форм нет. */
  const reload = () => {
    const store = new PageMemoryDrafts();
    for (const key of drafts.store.keys()) {
      store.write(key, drafts.store.read(key) as string);
    }
    return pageOf('side', { ...drafts, store });
  };
  return { page, side, reload, model, form, card };
};

const widgets = (form: {
  fields: readonly { name: string; widget: string }[];
}) => Object.fromEntries(form.fields.map((f) => [f.name, f.widget]));

describe('виджеты форм задач', () => {
  it('у каждого поля «Запланировать» — свой виджет', async () => {
    const t = await opened();
    t.form('plan').fields[1]?.binding.onInput('high');

    expect(widgets(t.form('plan'))).toEqual({
      title: 'text',
      priority: 'radio',
      reason: 'textarea',
      labels: 'checkboxes',
      dueOn: 'date',
      effort: 'scale',
      remindMe: 'checkbox',
    });
  });

  it('у каждого поля «Править» и «Напомнить» — свой виджет', async () => {
    const t = await opened();
    await t.card();

    expect(widgets(t.form('edit', t.side))).toMatchObject({
      title: 'text',
      priority: 'radio',
      labels: 'checkboxes',
      accessCode: 'secret',
    });
    expect(widgets(t.form('remind', t.side))).toEqual({
      urgent: 'radio',
      remindOn: 'date',
    });
  });

  it('секрет, не переживший перезагрузку, просят заново до отправки', async () => {
    const t = await opened();
    await t.card();
    const code = t
      .form('edit', t.side)
      .fields.find((f) => f.name === 'accessCode');
    code?.binding.onInput('1234');

    const again = t.reload();
    const reloaded = t.form('edit', again);

    expect(reloaded.fields.find((f) => f.name === 'accessCode')).toMatchObject({
      value: '',
      issues: ['Введи заново: Код доступа'],
    });
    expect(reloaded.open).toBe(true);
  });
});
