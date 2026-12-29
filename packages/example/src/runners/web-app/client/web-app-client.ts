import type { AppCodeLoaders } from 'dmg-ui';
import {
  adoptDrafts,
  type ClientEnd,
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
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { WEB_PATHS } from '../../web/common/web.const';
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
import { whoAmI } from './who-am-i';

/** Что странице даёт среда: окно и адрес читает один `main.ts`. */
export type WebAppClientEnv = {
  readonly browser: Window;
  readonly root: HTMLElement;
  readonly origin: string;
  connect(): WebSocket;
  reload(): void;
  /** Строка консоли — только фиксированный текст. */
  log(text: string): void;
};

const FAULT = 'Сбой страницы';

/** Владелец черновиков гостя: субъекта у него нет. */
const GUEST_OWNER = 'guest';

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
      connect: async () => {
        await this.admit();
        return reconnector.connect();
      },
      load: () => loadAppCodes(ExampleWebAppUiAppDef, codes),
      ready: (end) => this.open(reconnector, end, codes),
      failed: () => {
        reconnector.close();
        this.failed();
      },
    });
  }

  /** До соединения нужен пропуск: нет никакого — взять гостевой. */
  private async admit(): Promise<void> {
    const { browser } = this.env;
    const me = await whoAmI({
      fetch: (url) => browser.fetch(url),
      clock: new PageSystemClock(),
    });
    if (me.kind !== 'answer') throw new Error(`/_me: ${me.kind}`);
    if (me.who !== 'none') return;
    const issued = await browser.fetch(WEB_PATHS.guest, { method: 'POST' });
    if (!issued.ok) throw new Error('пропуск гостя не выдан');
  }

  private async open(
    reconnector: PageReconnector,
    end: ClientEnd,
    codes: AppCodeLoaders,
  ): Promise<void> {
    const { env } = this;
    const fault = () => env.log(FAULT);
    const uuid = WebAppClient.uuidOf(end);
    const store = new PageBrowserDrafts(env.browser);
    // Набранное гостя — вошедшему; до клиента, пока ни одна форма не жива.
    if (uuid !== undefined) adoptDrafts(store, GUEST_OWNER, uuid);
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
      store,
      owner: () => WebAppClient.uuidOf(current) ?? GUEST_OWNER,
    };
    const passports = ModulePassports.of(
      ExampleWebAppUiAppDef,
      exampleWebAppRoutes,
    );
    const shell = new WebAppShell({
      client,
      entries: webAppEntries(client, passports, fault, drafts),
      app: {
        locale: end.context.locale,
        timeZone: end.context.timeZone,
        theme: 'light',
        link: 'online',
        readOnly: false,
        own: {
          delegate: end.context.delegate,
          ...(end.context.subject === undefined
            ? {}
            : { subject: end.context.subject }),
        },
      },
      fault,
    });
    mount(Shell, {
      target: env.root,
      props: {
        shell,
        passports,
        drafts,
        person: EXAMPLE_PEOPLE.find((person) => person.uuid === uuid),
      },
    });
    this.links(shell);
    await client.boot().catch(fault);
  }

  /** `uuid` вошедшего из `hello`; у гостя — нет. */
  private static uuidOf({ context }: ClientEnd): string | undefined {
    return context.subject === undefined
      ? undefined
      : exampleSubjectWire.revive(context.subject).uuid;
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
