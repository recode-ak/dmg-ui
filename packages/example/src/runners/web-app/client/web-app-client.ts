import type { AppCodeLoaders } from 'dmg-ui';
import {
  ModulePassports,
  PageBrowserDrafts,
  PageBrowserHistory,
  PageBrowserSocket,
  PageClient,
  PageReconnector,
  PageSystemClock,
} from 'dmg-ui/web-ui';
import { mount } from 'svelte';
import { LinkClick } from '../../../frontend/web-kit/link-click';
import { CLIENT_TEXTS } from '../../web/client/client-texts.const';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { StepPlace } from '../../web/view/step-place';
import { exampleWebAppPlacements } from '../example-web-app.placements';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { webAppCodes } from '../web-app-codes';
import Shell from './Shell.svelte';
import { webAppEntries } from './web-app-entries';
import { WebAppShell } from './web-app-shell';
import { loadAppCodes, startWebApp } from './web-app-start';

/** Что странице даёт среда: окно и адрес читает один `main.ts`. */
export type WebAppClientEnv = {
  readonly browser: Window;
  readonly root: HTMLElement;
  readonly origin: string;
  readonly locale: string;
  readonly timeZone: string;
  connect(): WebSocket;
  reload(): void;
  /** Строка консоли — только фиксированный текст. */
  log(text: string): void;
};

const FAULT = 'Сбой страницы';

/** Привязка web-приложения к браузеру: сокет, клиент, каркас, ссылки. */
export class WebAppClient {
  constructor(private readonly env: WebAppClientEnv) {}

  async start(): Promise<void> {
    const { env } = this;
    const reconnector = new PageReconnector({
      sockets: () => new PageBrowserSocket(env.connect()),
      clock: new PageSystemClock(),
    });
    env.browser.addEventListener('pagehide', () => reconnector.close());
    // Страница из кэша «Назад»: сокет закрыт навсегда — загрузить заново.
    env.browser.addEventListener('pageshow', (event) => {
      if (event.persisted) env.reload();
    });
    const codes = webAppCodes(ExampleWebAppUiAppDef);
    await startWebApp({
      connect: () => reconnector.connect(),
      load: () => loadAppCodes(ExampleWebAppUiAppDef, codes),
      ready: (end) => this.open(reconnector, end, codes),
      failed: () => {
        reconnector.close();
        this.failed();
      },
    });
  }

  private async open(
    reconnector: PageReconnector,
    end: Awaited<ReturnType<PageReconnector['connect']>>,
    codes: AppCodeLoaders,
  ): Promise<void> {
    const { env } = this;
    const fault = () => env.log(FAULT);
    const client = new PageClient({
      app: ExampleWebAppUiAppDef,
      codes,
      routes: exampleWebAppRoutes,
      end,
      placements: exampleWebAppPlacements,
      observer: { record: () => {} },
      faults: fault,
      history: new PageBrowserHistory(env.browser),
      stepPlace: StepPlace.key,
      reviveSubject: exampleSubjectWire.revive,
    });
    let current = end;
    reconnector.follow(end, (next) => {
      current = next;
      client.attach(next);
    });
    // Черновик — человека из пропуска: другой в той же вкладке его не видит.
    const drafts = {
      store: new PageBrowserDrafts(env.browser),
      owner: () => exampleSubjectWire.revive(current.context.subject).uuid,
    };
    const passports = ModulePassports.of(
      ExampleWebAppUiAppDef,
      exampleWebAppRoutes,
    );
    const shell = new WebAppShell({
      client,
      entries: webAppEntries(client, passports, fault, drafts),
      app: {
        locale: env.locale,
        timeZone: env.timeZone,
        theme: 'light',
        link: 'online',
        readOnly: false,
      },
      fault,
    });
    mount(Shell, { target: env.root, props: { shell, passports, drafts } });
    this.links(shell);
    await client.boot().catch(fault);
  }

  /** Страница не запустилась: фиксированный текст и «Обновить». */
  private failed(): void {
    const { env } = this;
    env.log(FAULT);
    const text = env.root.ownerDocument.createElement('p');
    text.textContent = CLIENT_TEXTS.failed;
    const button = env.root.ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = CLIENT_TEXTS.reload;
    button.onclick = () => env.reload();
    env.root.replaceChildren(text, button);
  }

  /** Щелчок по ссылке страницы — переход внутри неё по правилу `LinkClick`. */
  private links(shell: WebAppShell): void {
    const { browser, origin } = this.env;
    browser.addEventListener('click', (event) => {
      const anchor =
        event.target instanceof Element ? event.target.closest('a') : null;
      if (anchor === null) return;
      const path = LinkClick.target(
        {
          href: anchor.getAttribute('href') ?? undefined,
          button: event.button,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          defaultPrevented: event.defaultPrevented,
          target: anchor.getAttribute('target') ?? undefined,
          download: anchor.hasAttribute('download'),
        },
        origin,
      );
      if (path === undefined) return;
      event.preventDefault();
      void shell.follow(path);
    });
  }
}
