import type { AppCodeLoaders } from 'dmg-ui';
import {
  adoptDrafts,
  type ClientEnd,
  LinkClick,
  ModulePassports,
  ModuleShell,
  PageBrowserDrafts,
  PageBrowserSocket,
  PageClient,
  PageReconnector,
  PageSystemClock,
} from 'dmg-ui/web-ui';
import { mount, unmount } from 'svelte';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import { WEB_PATHS } from '../../web/common/web.const';
import { exampleSubjectWire } from '../../web/example-subject.wire';
import { StepPlace } from '../../web/view/step-place';
import { exampleWebAppPlacements } from '../example-web-app.placements';
import { exampleWebAppRoutes } from '../example-web-app.routes';
import { ExampleWebAppUiAppDef } from '../example-web-app.ui-app';
import { guardPresses } from '../page-kit/press-guard';
import { faultLine } from '../page-kit/shell-focus';
import { themeSource } from '../page-kit/theme-source';
import { startWebApp } from '../page-kit/web-app-start';
import { LeaveMark, LeaveNote, sendLeave } from './leave-mark';
import { ReleaseWatch } from './release-watch';
import Shell from './Shell.svelte';
import { SHELL_WORDS } from './shell-texts.const';
import { TabHistory } from './tab-history';
import { forgetDrafts, leaveTab } from './tab-leave';
import { TabPerson } from './tab-person';
import { tellUnloaded, webAppEntries } from './web-app-entries';
import { takeGuestPass, type WhoAmI, whoAmI } from './who-am-i';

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

/** Владелец черновиков гостя: субъекта у него нет. */
const GUEST_OWNER = 'guest';

/** Привязка web-приложения к браузеру: сокет, клиент, каркас, ссылки. */
export class WebAppClient {
  private readonly releases: ReleaseWatch;
  private readonly mark: LeaveMark;
  private readonly note: LeaveNote;
  /** Вкладка с открытым соединением: ей решать после неудачных попыток. */
  private tab: TabPerson | undefined;
  private shell: ModuleShell<HTMLElement> | undefined;
  /** Ответ `/_me`, с которым вкладка пошла соединяться. */
  private entered: WhoAmI = { kind: 'unreachable' };

  constructor(private readonly env: WebAppClientEnv) {
    this.releases = new ReleaseWatch(() => this.shell?.outdated());
    this.mark = new LeaveMark(env.browser);
    this.note = new LeaveNote(env.browser);
  }

  async start(): Promise<void> {
    const { env } = this;
    // До каркаса и модулей: их обработчики лишнего нажатия не увидят.
    guardPresses(env.browser);
    const reconnector = new PageReconnector({
      sockets: () => new PageBrowserSocket(env.connect()),
      clock: new PageSystemClock(),
      // Кончился ли вход, видно только по `/_me`.
      failed: () => {
        this.tab?.failed().catch(() => env.log(faultLine()));
      },
    });
    env.browser.addEventListener('pagehide', () => reconnector.close());
    // Страница из кэша «Назад»: сокет закрыт навсегда — загрузить заново.
    env.browser.addEventListener('pageshow', (event) => {
      if (event.persisted) env.reload();
    });
    await startWebApp({
      connect: async () => {
        await this.admit();
        return reconnector.connect();
      },
      // Реестр — отдельным куском: сломанный модуль кода даёт отказ словами,
      // а не заготовку вместо страницы.
      load: async () =>
        (await import('../web-app-codes')).webAppCodes(ExampleWebAppUiAppDef),
      ready: (end, codes) => this.open(reconnector, end, codes),
      failed: () => {
        reconnector.close();
        this.failed();
      },
    });
  }

  private async who(): Promise<WhoAmI> {
    const me = await whoAmI({
      fetch: (url) => this.env.browser.fetch(url),
      clock: new PageSystemClock(),
    });
    this.releases.see(me);
    return me;
  }

  /** До соединения нужен пропуск: нет никакого — взять гостевой. */
  private async admit(): Promise<void> {
    const me = await this.who();
    if (me.kind !== 'answer') throw new Error(`/_me: ${me.kind}`);
    this.entered = me;
    this.mark.seen(me);
    // Выход без ответа: до каркаса, пока черновики не взяла ни одна форма.
    this.note.settle(me, (uuid) => {
      this.mark.set(uuid);
      forgetDrafts(new PageBrowserDrafts(this.env.browser));
    });
    if (me.who === 'none') await this.guest();
  }

  private guest(): Promise<void> {
    return takeGuestPass({
      fetch: (url, init) => this.env.browser.fetch(url, init),
      clock: new PageSystemClock(),
    });
  }

  private async open(
    reconnector: PageReconnector,
    end: ClientEnd,
    codes: AppCodeLoaders,
  ): Promise<void> {
    const { env } = this;
    const fault = (module?: string) => env.log(faultLine(module));
    // Ошибка клиента в `fault` не идёт: аргумент — имя раздела.
    const failed = () => fault();
    const person = TabPerson.personOf(WebAppClient.uuidOf(end), this.entered);
    const store = new PageBrowserDrafts(env.browser);
    // Набранное гостя — вошедшему; до клиента, пока ни одна форма не жива.
    if (person !== undefined) adoptDrafts(store, GUEST_OWNER, person);
    const history = new TabHistory(env.browser, person);
    const client = new PageClient({
      app: ExampleWebAppUiAppDef,
      codes,
      routes: exampleWebAppRoutes,
      end,
      placements: exampleWebAppPlacements,
      observer: { record: () => {} },
      faults: failed,
      history,
      stepPlace: StepPlace.key,
      reviveSubject: exampleSubjectWire.revive,
    });
    let view: Record<string, unknown> | undefined;
    const tab = new TabPerson({
      person,
      uuidOf: WebAppClient.uuidOf,
      who: () => this.who(),
      attach: (next) => client.attach(next),
      leave: (himself) =>
        leaveTab(
          {
            disconnect: () => reconnector.close(),
            unmount: () => {
              if (view !== undefined) unmount(view);
            },
            // Гость, который вошёл, своё состояние сохраняет.
            forget: () => {
              if (person !== undefined) history.forget();
            },
            drafts: store,
            reload: () => env.reload(),
          },
          himself,
        ),
      marked: (uuid) => this.mark.has(uuid),
      guest: () => this.guest(),
      // Набранное остаётся: страница не перезагружается.
      signOut: () => {
        reconnector.close();
        this.shell?.signOut();
      },
    });
    this.tab = tab;
    reconnector.follow(end, (next) => {
      // После переподключения сервер мог стать новым выпуском.
      void this.who();
      return tab.next(next);
    });
    tab.first(end);
    // Владелец черновиков — первый человек вкладки, а не тот, чей нынешний конец.
    const drafts = { store, owner: () => person ?? GUEST_OWNER };
    const passports = ModulePassports.of(
      ExampleWebAppUiAppDef,
      exampleWebAppRoutes,
    );
    const shell = new ModuleShell<HTMLElement>({
      app: ExampleWebAppUiAppDef,
      routes: exampleWebAppRoutes,
      placements: exampleWebAppPlacements,
      client,
      entries: tellUnloaded(
        webAppEntries(client, passports, fault, drafts),
        () => void this.who(),
      ),
      now: Date.now,
      theme: themeSource(env.browser),
      fault,
    });
    this.shell = shell;
    // Заготовка страницы своё отстояла.
    env.root.replaceChildren();
    view = mount(Shell, {
      target: env.root,
      props: {
        shell,
        passports,
        drafts,
        person: EXAMPLE_PEOPLE.find(({ uuid }) => uuid === person),
        changeRights: () => this.changeRights(failed),
        leave: (form: HTMLFormElement) => {
          void sendLeave({
            fetch: (url, init) => env.browser.fetch(url, init),
            submit: () => form.submit(),
            mark: this.mark,
            note: this.note,
            person,
            left: () => tab.leftHere(),
          });
        },
        update: () => env.reload(),
      },
    });
    this.links(shell);
    // Выход в другой вкладке; отметка могла встать, пока страница грузилась.
    this.mark.watch(() => tab.checkLeft());
    tab.checkLeft();
    await client.boot().catch(failed);
  }

  /** Новые права приходят в канал сообщением `context`, ответ пуст. */
  private changeRights(fault: () => void): void {
    this.env.browser
      .fetch(WEB_PATHS.rights, { method: 'POST' })
      .then((response) => {
        if (!response.ok) fault();
      }, fault);
  }

  /** `uuid` вошедшего из `hello`; у гостя и без перевода субъекта — нет. */
  private static uuidOf({ context }: ClientEnd): string | undefined {
    if (context.subject === undefined) return undefined;
    try {
      return exampleSubjectWire.revive(context.subject).uuid;
    } catch {
      return undefined;
    }
  }

  /** Страница не запустилась: фиксированный текст и «Повторить». */
  private failed(): void {
    const { env } = this;
    env.log(faultLine());
    const part = <K extends keyof HTMLElementTagNameMap>(
      tag: K,
      name: string,
      text: string,
    ) => {
      const node = env.root.ownerDocument.createElement(tag);
      node.className = name;
      node.textContent = text;
      return node;
    };
    const button = part('button', 'dmg-go', SHELL_WORDS.retry);
    button.type = 'button';
    button.onclick = () => env.reload();
    env.root.replaceChildren(
      part('h1', 'dmg-say', SHELL_WORDS.unavailable),
      part('p', 'dmg-sub', SHELL_WORDS.later),
      button,
    );
  }

  /** Щелчок по ссылке страницы — переход внутри неё по правилу `LinkClick`. */
  private links(shell: ModuleShell<HTMLElement>): void {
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
