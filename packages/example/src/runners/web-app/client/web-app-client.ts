import type { AppCodeLoaders } from 'dmg-ui';
import {
  adoptDrafts,
  type ClientEnd,
  type ModuleShell,
  PageBrowserDrafts,
  type PageReconnector,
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
import { InstallOffer } from '../page-kit/install-offer';
import type { LinkPress } from '../page-kit/link-press';
import { openPage, type PageEnv, startPage } from '../page-kit/page-start';
import { faultLine } from '../page-kit/shell-focus';
import { TelegramExit } from '../page-kit/telegram-exit';
import { LeaveMark, LeaveNote, sendLeave } from '../page-leave/leave-mark';
import { TabHistory } from '../page-leave/tab-history';
import { forgetDrafts, leaveTab } from '../page-leave/tab-leave';
import { TabPerson } from '../page-leave/tab-person';
import { takeGuestPass, type WhoAmI, whoAmI } from '../page-leave/who-am-i';
import Shell from './Shell.svelte';
import { SHELL_WORDS } from './shell-texts.const';
import { webAppEntries } from './web-app-entries';

/** Владелец черновиков гостя: субъекта у него нет. */
const GUEST_OWNER = 'guest';

/** Учебное приложение: `page-kit` и сверху вход людей, гость, выход. */
export class WebAppClient {
  private readonly mark: LeaveMark;
  private readonly note: LeaveNote;
  /** Заведено сразу: событие браузера об установке приходит рано. */
  private readonly install: InstallOffer;
  /** Вкладка с открытым соединением: ей решать после неудачных попыток. */
  private tab: TabPerson | undefined;
  private shell: ModuleShell<HTMLElement> | undefined;
  /** Ответ `/_me`, с которым вкладка пошла соединяться. */
  private entered: WhoAmI = { kind: 'unreachable' };

  constructor(
    private readonly env: PageEnv,
    /** Вход через Telegram вместо учебных кнопок. */
    private readonly telegram = false,
  ) {
    this.mark = new LeaveMark(env.browser);
    this.note = new LeaveNote(env.browser);
    this.install = new InstallOffer(env.browser);
  }

  start(): Promise<void> {
    const { env } = this;
    return startPage(env, {
      words: SHELL_WORDS,
      admit: () => this.admit(),
      // Кончился ли вход, видно только по `/_me`.
      lost: () => {
        this.tab?.failed().catch(() => env.log(faultLine()));
      },
      // Реестр — отдельным куском: сломанный модуль кода даёт отказ словами,
      // а не заготовку вместо страницы.
      load: async () =>
        (await import('../web-app-codes')).webAppCodes(ExampleWebAppUiAppDef),
      ready: (end, codes, reconnector, link) =>
        this.open(reconnector, end, codes, link),
    });
  }

  private who(): Promise<WhoAmI> {
    return whoAmI({
      fetch: (url) => this.env.browser.fetch(url),
      clock: new PageSystemClock(),
    });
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
    // Пропуск продлевается каждым открытием (`/_guest`); без него вкладке нечем
    // соединяться — только это и ждём.
    if (me.who === 'none') await this.guest();
    else this.guest().catch(() => {});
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
    link: LinkPress,
  ): Promise<void> {
    const { env } = this;
    const person = TabPerson.personOf(WebAppClient.uuidOf(end), this.entered);
    const store = new PageBrowserDrafts(env.browser);
    // Набранное гостя — вошедшему; до клиента, пока ни одна форма не жива.
    if (person !== undefined) adoptDrafts(store, GUEST_OWNER, person);
    const history = new TabHistory(env.browser, person);
    // Владелец черновиков — первый человек вкладки, а не тот, чей нынешний конец.
    const drafts = { store, owner: () => person ?? GUEST_OWNER };
    const page = openPage(env, {
      link,
      app: ExampleWebAppUiAppDef,
      codes,
      routes: exampleWebAppRoutes,
      placements: exampleWebAppPlacements,
      end,
      history,
      stepPlace: StepPlace.key,
      reviveSubject: exampleSubjectWire.revive,
      notes: async () =>
        (await import('../web-app-notes')).webAppNotes(ExampleWebAppUiAppDef),
      entries: (client, passports, fault) =>
        webAppEntries(client, passports, fault, drafts),
    });
    const { client, shell, passports, boot } = page;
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
    reconnector.follow(end, (next) => tab.next(next));
    tab.first(end);
    this.shell = shell;
    // Заготовка страницы своё отстояла.
    env.root.replaceChildren();
    view = mount(Shell, {
      target: env.root,
      props: {
        shell,
        passports,
        drafts,
        link: page.link,
        theme: page.theme,
        person: EXAMPLE_PEOPLE.find(({ uuid }) => uuid === person),
        telegram: this.telegram,
        exit: new TelegramExit(env.browser),
        install: this.install,
        changeRights: () => this.changeRights(() => env.log(faultLine())),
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
    // Выход в другой вкладке; отметка могла встать, пока страница грузилась.
    this.mark.watch(() => tab.checkLeft());
    tab.checkLeft();
    this.askOnReturn(tab);
    await boot();
  }

  /** Вернулись на вкладку: после «Вход закончился» мог войти другой. */
  private askOnReturn(tab: TabPerson): void {
    const { browser, log } = this.env;
    const returned = () => {
      if (browser.document.visibilityState !== 'visible') return;
      tab.returned().catch(() => log(faultLine()));
    };
    for (const type of ['visibilitychange', 'focus', 'online'] as const) {
      browser.addEventListener(type, returned);
    }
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
}
