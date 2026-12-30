<script lang="ts">
import type {
  ModulePassport,
  ModuleShell,
  PageDrafts,
  PageNotice,
  ViewSource,
} from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { APP_BRAND } from '../app-brand.const';
import type { InstallOffer } from '../page-kit/install-offer';
import type { LinkState } from '../page-kit/link-press';
import PageFrame from '../page-kit/PageFrame.svelte';
import type { PageTheme } from '../page-kit/page-theme';
import ThemePick from '../page-kit/ThemePick.svelte';
import { MENU_ICONS } from './menu-icons.const';
import { menuOf } from './menu-of';
import { SHELL_WORDS } from './shell-texts.const';

const {
  shell,
  passports,
  drafts,
  link,
  theme,
  person,
  install,
  changeRights,
  leave,
  update,
}: {
  shell: ModuleShell<HTMLElement>;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
  /** Слова о связи после нажатия без неё. */
  link: ViewSource<LinkState>;
  /** Выбор темы устройства. */
  theme: PageTheme;
  /** Вошедший; нет — гость. */
  person: ExamplePerson | undefined;
  /** Можно ли поставить на главный экран и чем. */
  install: InstallOffer;
  /** Учебное: меняет право администратора себе; в продукте так нельзя. */
  changeRights(): void;
  /** «Выйти»: форма — запасной путь, если запрос не прошёл. */
  leave(form: HTMLFormElement): void;
  /** Взять новый выпуск: перезагрузка страницы. */
  update(): void;
} = $props();

let account: HTMLDetailsElement;
/** «Выйти» нажато: ответа ждут до нескольких секунд, уходит вся вкладка. */
let leaving = $state(false);
/** Как поставить; событие браузера может прийти и после каркаса. */
let way = $state(install.way);
install.watch(() => (way = install.way));
/** Шаги установки словами раскрыты. */
let steps = $state(false);

const menu = $derived(menuOf(passports));

/** «Войти» — к формам входа в шапке: своя, если вкладка была человеком. */
const toEnter = () => {
  account.open = true;
  const own = account.querySelector<HTMLButtonElement>(
    `[data-enter="${person?.key}"]`,
  );
  (own ?? account.querySelector<HTMLButtonElement>('[data-enter]'))?.focus();
};

/** Лист под именем лежит поверх экрана: Escape и щелчок мимо его убирают. */
const closeOnEscape = (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || !account.open) return;
  account.open = false;
  account.querySelector('summary')?.focus();
};

/** На спуске, до обработчиков: «Войти» мимо листа раскрывает его следом. */
const closeOutside = (event: MouseEvent) => {
  if (!account.contains(event.target as Node)) account.open = false;
};
</script>

<svelte:window onkeydown={closeOnEscape} onclickcapture={closeOutside} />

{#snippet enterAs(other: ExamplePerson, look: 'dmg-alt' | 'dmg-even', offline: boolean)}
  <form method="post" action="{WEB_PATHS.enter}{other.key}">
    <button
      type="submit"
      class={look}
      data-enter={other.key}
      disabled={offline}
    >
      {person === undefined
        ? `${SHELL_WORDS.iam} ${other.name}`
        : `${SHELL_WORDS.enter}: ${other.name}`}
    </button>
  </form>
{/snippet}

<PageFrame {shell} {passports} {drafts} {link} {update} words={SHELL_WORDS}>
  {#snippet top(current: string | undefined, notice: PageNotice)}
  <header class="app-top">
    <span class="app-brand">
      <svg class="app-mark" viewBox="0 0 24 24" aria-hidden="true">
        <path d={APP_BRAND.mark} />
      </svg>
      <span>{APP_BRAND.name}</span>
    </span>
    <nav class="app-menu" aria-label={SHELL_WORDS.menu}>
      {#each menu.main as item (item.href)}
        <a
          href={item.href}
          aria-current={item.href === current ? 'page' : undefined}
        >
          {#if MENU_ICONS[item.href] !== undefined}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={MENU_ICONS[item.href]} />
            </svg>
          {/if}
          {item.label}
        </a>
      {/each}
    </nav>
    <details class="app-me" bind:this={account}>
      <summary>{person?.name ?? SHELL_WORDS.enter}</summary>
      <div>
        {#each EXAMPLE_PEOPLE as other (other.key)}
          {#if notice.link === 'signed-out' || other.key !== person?.key}
            {@render enterAs(other, 'dmg-alt', notice.link === 'offline')}
          {/if}
        {/each}
        {#if person !== undefined && notice.link !== 'signed-out'}
          {#if way !== undefined}
            <button
              type="button"
              class="dmg-alt"
              data-install
              onclick={() => {
                if (way === 'button') void install.ask();
                else steps = !steps;
              }}>{SHELL_WORDS.install}</button
            >
            {#if way === 'steps' && steps}
              <p class="dmg-sub app-steps" role="status">
                {SHELL_WORDS.installSteps}
              </p>
            {/if}
          {/if}
          <button
            type="button"
            class="dmg-alt"
            data-rights
            disabled={notice.link === 'offline'}
            onclick={changeRights}>{SHELL_WORDS.rights}</button
          >
          <form
            method="post"
            action={WEB_PATHS.leave}
            onsubmit={(event) => {
              event.preventDefault();
              leaving = true;
              leave(event.currentTarget);
            }}
          >
            <button
              type="submit"
              class="dmg-alt"
              disabled={leaving || notice.link === 'offline'}
              >{leaving ? SHELL_WORDS.leaving : SHELL_WORDS.leave}</button
            >
          </form>
        {/if}
        <!-- Выбор — устройства, а не человека: он есть и у гостя. -->
        <ThemePick {theme} words={SHELL_WORDS} />
      </div>
    </details>
  </header>
  {/snippet}
  {#snippet enter()}
    <button type="button" class="dmg-alt" onclick={toEnter}
      >{SHELL_WORDS.enter}</button
    >
  {/snippet}
  {#snippet signIn(notice: PageNotice)}
    <p class="dmg-sub">{SHELL_WORDS.demo}</p>
    <!-- Равный выбор: ни одна не главная. -->
    <div class="dmg-acts">
      {#each EXAMPLE_PEOPLE as other (other.key)}
        {@render enterAs(other, 'dmg-even', notice.link === 'offline')}
      {/each}
    </div>
  {/snippet}
  {#snippet after()}
    <details class="app-faults">
      <summary>{SHELL_WORDS.faults}</summary>
      <nav aria-label={SHELL_WORDS.faults}>
        {#each menu.trial as item (item.href)}
          <a class="dmg-alt" href={item.href}>{item.label}</a>
        {/each}
      </nav>
    </details>
  {/snippet}
</PageFrame>
