<script lang="ts">
import type {
  ModulePassport,
  ModuleShell,
  PageDrafts,
  PageNotice,
  ViewSource,
} from 'dmg-ui/web-ui';
import { flushSync } from 'svelte';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { APP_BRAND } from '../app-brand.const';
import type { InstallOffer } from '../page-kit/install-offer';
import type { LinkState } from '../page-kit/link-press';
import PageFrame from '../page-kit/PageFrame.svelte';
import type { PageTheme } from '../page-kit/page-theme';
import ThemePick from '../page-kit/ThemePick.svelte';
import type { TelegramExit } from '../page-kit/telegram-exit';
import { SIGN_IN_WORDS } from '../sign-in/sign-in-words.const';
import { MENU_ICONS } from './menu-icons.const';
import { menuOf } from './menu-of';
import { SHELL_WORDS } from './shell-texts.const';

/** `POST` начинает вход (`sign-in/telegram-entry`, там же — серверное имя). */
const ENTRY_PATH = '/_enter';

const {
  shell,
  passports,
  drafts,
  link,
  theme,
  person,
  telegram,
  exit,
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
  /** Вход через Telegram вместо учебных кнопок (точка `main-telegram`). */
  telegram: boolean;
  /** Встроенный браузер Telegram: вместо входа — выход в обычный. */
  exit: Pick<TelegramExit, 'way' | 'address'>;
  /** Можно ли поставить на главный экран и чем. */
  install: InstallOffer;
  /** Учебное: меняет право администратора себе; в продукте так нельзя. */
  changeRights(): void;
  /** «Выйти»: форма — запасной путь, если запрос не прошёл. */
  leave(form: HTMLFormElement): void;
  /** Взять новый выпуск: перезагрузка страницы. */
  update(): void;
} = $props();

/** Гостю с Telegram кнопка входа — в шапке, рядом с листом. */
// svelte-ignore state_referenced_locally
const direct = telegram && person === undefined;

let account: HTMLDetailsElement;
/** «Выйти» нажато: ответа ждут до нескольких секунд, уходит вся вкладка. */
let leaving = $state(false);
/** Как поставить; событие браузера может прийти и после каркаса. */
let way = $state(install.way);
install.watch(() => (way = install.way));
/** Шаги установки словами раскрыты. */
let steps = $state(false);

const menu = $derived(menuOf(passports));

/** Ссылка из браузера Telegram наружу — на нынешнюю страницу. */
let away = $state(exit.address());
/** До перехода по ссылке: страница могла перейти на другой экран. */
const pointAway = () => {
  away = exit.address();
  flushSync();
};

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

<!--
  Встроенный браузер Telegram: вход из него не возвращается. Без `target`:
  страница остаётся на месте.
-->
{#snippet outside(look: 'dmg-alt' | 'dmg-go')}
  {#if exit.way === 'menu'}
    <span class="dmg-sub">{SHELL_WORDS.inBrowser}</span>
  {:else}
    <a class={look} href={away} onclick={pointAway}>
      {exit.way === 'safari' ? SHELL_WORDS.openSafari : SHELL_WORDS.openBrowser}
    </a>
  {/if}
{/snippet}

<!-- Обычная форма: страница уходит в Telegram целиком. -->
{#snippet byTelegram(look: 'dmg-alt' | 'dmg-go', offline: boolean, wide: boolean)}
  {#if exit.way !== undefined}
    {@render outside(look)}
  {:else}
  <form method="post" action={ENTRY_PATH}>
    <button
      type="submit"
      class={look}
      data-enter="telegram"
      aria-label={SHELL_WORDS.telegram}
      disabled={offline}
    >
      <!-- Одним блоком: кнопка — flex, иначе части разъехались бы. -->
      <span>
        {#if wide}{SHELL_WORDS.telegram}{:else}{SHELL_WORDS.enter}<span
            class="app-wide">{SHELL_WORDS.telegram.slice(SHELL_WORDS.enter.length)}</span
          >{/if}
      </span>
    </button>
  </form>
  {/if}
{/snippet}

{#snippet sheet(notice: PageNotice)}
    <details class="app-me" bind:this={account}>
      {#if direct}
        <summary aria-label={SHELL_WORDS.settings}></summary>
      {:else}
        <summary>{person?.name ?? SHELL_WORDS.enter}</summary>
      {/if}
      <div>
        {#if !telegram}
          {#each EXAMPLE_PEOPLE as other (other.key)}
            {#if notice.link === 'signed-out' || other.key !== person?.key}
              {@render enterAs(other, 'dmg-alt', notice.link === 'offline')}
            {/if}
          {/each}
        {/if}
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
    {#if direct}
      <div class="app-account">
        {@render byTelegram('dmg-alt', notice.link === 'offline', false)}
        {@render sheet(notice)}
      </div>
    {:else}
      {@render sheet(notice)}
    {/if}
  </header>
  {/snippet}
  {#snippet enter()}
    {#if telegram}
      {@render byTelegram('dmg-alt', false, false)}
    {:else}
      <button type="button" class="dmg-alt" onclick={toEnter}
        >{SHELL_WORDS.enter}</button
      >
    {/if}
  {/snippet}
  {#snippet signIn(notice: PageNotice)}
    {#if telegram && exit.way !== undefined}
      <!-- Без адреса слов экрана хватает: короткие не повторяются. -->
      {#if exit.way !== 'menu'}
        {@render outside('dmg-go')}
      {/if}
      <p class="dmg-sub">{SHELL_WORDS.outsideHow}</p>
    {:else if telegram}
      {@render byTelegram('dmg-go', notice.link === 'offline', true)}
      <p class="dmg-sub">{SIGN_IN_WORDS.leaving}</p>
    {:else}
      <p class="dmg-sub">{SHELL_WORDS.demo}</p>
      <!-- Равный выбор: ни одна не главная. -->
      <div class="dmg-acts">
        {#each EXAMPLE_PEOPLE as other (other.key)}
          {@render enterAs(other, 'dmg-even', notice.link === 'offline')}
        {/each}
      </div>
    {/if}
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
