import { afterEach, describe, expect, it } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { MemoryLogger, useTempDir } from 'dmg-core/testing';
import { CreateTaskUcDef, ListTasksUcDef } from 'dmg-core/testing/example';
import { MemoryUiObserver } from 'dmg-ui/testing';
import { PageBrowserSocket, PageClient, PageSocketEnd } from 'dmg-ui/web-ui';
import { WEB_PATHS } from '../../web/common/web.const';
import { WebServer } from '../../web/server/web-server';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import { WEB_APP_PRODUCT } from './web-app-product';

const tmp = useTempDir('web-app-product-');
const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Вкладка гостя на поднятом сервере web-приложения. */
const guestTab = async () => {
  const logger = new MemoryLogger();
  const server = await WebServer.start({
    port: 0,
    dataDir: tmp().path,
    delayMs: 0,
    logger,
    product: WEB_APP_PRODUCT,
  });
  stops.push(() => server.stop());
  const origin = server.origins[0] ?? '';
  const issued = await fetch(`${origin}${WEB_PATHS.guest}`, {
    method: 'POST',
    headers: { Origin: origin },
  });
  const [cookie = ''] = (issued.headers.getSetCookie()[0] ?? '').split(';');
  const end = await PageSocketEnd.connect(
    new PageBrowserSocket(
      new WebSocket(`ws://127.0.0.1:${server.port}${WEB_PATHS.socket}`, {
        headers: { Origin: origin, Cookie: cookie },
      }),
    ),
  );
  if (!end.ok) throw new Error('гость не соединился');
  const client = new PageClient({
    app: ExampleWebAppUiAppDef,
    codes: webAppCodes(ExampleWebAppUiAppDef),
    routes: exampleWebAppRoutes,
    end: end.value,
    observer: new MemoryUiObserver(),
  });
  return { client, cookie, logger, end: end.value };
};

describe('WEB_APP_PRODUCT — сборка web-приложения', () => {
  it('раздел — свой кусок, «через раз» только кусок missing', async () => {
    const assets = await WEB_APP_PRODUCT.assets();
    const chunks = assets.chunks ?? [];

    expect(chunks.length).toBeGreaterThan(5);
    expect(assets.code).toContain('_c-');
    expect(chunks.filter((chunk) => chunk.flaky)).toHaveLength(1);
    expect(chunks.find((chunk) => chunk.flaky)?.code).toContain(
      'Код раздела приехал.',
    );
  });
});

describe('WEB_APP_PRODUCT — вид страницы', () => {
  it('стили: детали пакета, затем расстановка и тема примера', async () => {
    const { styles } = await WEB_APP_PRODUCT.assets();
    const parts = styles.indexOf('.dmg-go');
    const shell = styles.indexOf('.app-menu');

    expect(parts).toBeGreaterThan(-1);
    expect(shell).toBeGreaterThan(parts);
  });

  it('заготовка до скрипта: знак, имя, очертания и «Повторить» без скрипта', () => {
    const { head, body } = WEB_APP_PRODUCT.page ?? { head: '', body: '' };

    expect(head).toBe('<meta name="color-scheme" content="light dark">');
    expect(body).toMatch(/<svg[^>]*aria-hidden="true"/);
    // Имя в `span`: при крупном тексте обрезается оно, а не ложится на соседа.
    expect(body).toContain('<span>Задачник</span>');
    expect(body).toContain('class="dmg-wait"');
    expect(body).toContain('<a class="dmg-alt" href="">Повторить</a>');
    expect(body).not.toMatch(/<script|style=/);
  });
});

describe('WEB_APP_PRODUCT — гость по сокету', () => {
  it('открывает «Объявления»; задачи ему ни записать, ни прочитать', async () => {
    const tab = await guestTab();

    await tab.client.route('/announcements');
    const created = await tab.client.call(CreateTaskUcDef, { title: 'Хлеб' });
    const listed = await tab.client.call(ListTasksUcDef, {});

    expect(tab.client.region('main').view?.data).toMatchObject({
      items: expect.arrayContaining(['Объявления можно читать и без входа']),
    });
    const unauthorized = {
      kind: 'refused',
      refusal: { code: CoreErrors.UNAUTHORIZED.code },
    };
    expect(created).toMatchObject(unauthorized);
    expect(listed).toMatchObject(unauthorized);
    const log = JSON.stringify(tab.logger.records);
    const [, uuid = tab.cookie] = tab.cookie.split('.');
    expect(uuid).not.toBe('');
    expect(log).not.toContain(uuid);
    expect(log).not.toContain(tab.cookie.split('=')[1]);
    tab.end.close();
  });
});
