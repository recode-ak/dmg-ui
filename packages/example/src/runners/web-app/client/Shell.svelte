<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, PageDrafts } from 'dmg-ui/web-ui';
import { tick } from 'svelte';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { APP_BRAND } from '../app-brand.const';
import { MENU_ICONS } from './menu-icons.const';
import { menuOf } from './menu-of';
import { SHELL_WORDS } from './shell-texts.const';
import { closeToMain, retryToHeading, type WebAppShell } from './web-app-shell';

const {
  shell,
  passports,
  drafts,
  person,
  changeRights,
  update,
}: {
  shell: WebAppShell;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
  /** Вошедший; нет — гость. */
  person: ExamplePerson | undefined;
  /** Учебное: меняет право администратора себе; в продукте так нельзя. */
  changeRights(): void;
  /** Взять новый выпуск: перезагрузка страницы. */
  update(): void;
} = $props();

// svelte-ignore state_referenced_locally
let bars = $state.raw(shell.bars());
// svelte-ignore state_referenced_locally
let viewer = $state.raw(shell.viewer());
// svelte-ignore state_referenced_locally
let notice = $state.raw(shell.notice());
let account: HTMLDetailsElement;

const signedOut = $derived(notice.link === 'signed-out');
const menu = $derived(menuOf(passports, viewer));
/** Путь `main` без строки запроса: по нему отмечен пункт меню. */
const current = $derived(
  bars.find((bar) => bar.region === 'main')?.href?.split('?')[0],
);
const beside = $derived(bars.some((bar) => bar.closable && bar.open));
const front = $derived(bars.find((bar) => bar.front)?.region);

/** «Войти» — к формам входа в шапке: своя, если вкладка была человеком. */
const toEnter = () => {
  account.open = true;
  const own = account.querySelector<HTMLButtonElement>(
    `[data-enter="${person?.key}"]`,
  );
  (own ?? account.querySelector<HTMLButtonElement>('[data-enter]'))?.focus();
};

/** Кадр после отрисовки каркаса: разделы успевают нарисоваться. */
const frame = async () => {
  await tick();
  await new Promise(requestAnimationFrame);
};

$effect(() =>
  shell.watchViewer((next) => {
    viewer = next;
  }),
);

$effect(() =>
  shell.watchNotice((next) => {
    notice = next;
  }),
);

$effect(() =>
  shell.watch((next) => {
    bars = next;
  }),
);
</script>

<div class="app">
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
          {#if signedOut || other.key !== person?.key}
            <form method="post" action="{WEB_PATHS.enter}{other.key}">
              <button
                type="submit"
                class="dmg-alt"
                data-enter={other.key}
                disabled={notice.link === 'offline'}
              >
                {person === undefined
                  ? `${SHELL_WORDS.iam} ${other.name}`
                  : `${SHELL_WORDS.enter}: ${other.name}`}
              </button>
            </form>
          {/if}
        {/each}
        {#if person !== undefined && !signedOut}
          <button
            type="button"
            class="dmg-alt"
            data-rights
            disabled={notice.link === 'offline'}
            onclick={changeRights}>{SHELL_WORDS.rights}</button
          >
          <form method="post" action={WEB_PATHS.leave}>
            <button
              type="submit"
              class="dmg-alt"
              disabled={notice.link === 'offline'}>{SHELL_WORDS.leave}</button
            >
          </form>
        {/if}
      </div>
    </details>
  </header>
  <div class="app-strips">
    {#if notice.link === 'offline'}
      <p class="dmg-strip" data-notice="offline" data-late>
        {#if notice.since === undefined}
          {SHELL_WORDS.offline}
        {:else}
          {SHELL_WORDS.offline}. {SHELL_WORDS.dataAt}
          {notice.since}
        {/if}
      </p>
    {:else if signedOut}
      <p class="dmg-strip" data-notice="signed-out">
        {SHELL_WORDS.signedOut}
        <button type="button" class="dmg-alt" onclick={toEnter}
          >{SHELL_WORDS.enter}</button
        >
      </p>
    {/if}
    {#if notice.outdated}
      <p class="dmg-strip" data-notice="outdated">
        {SHELL_WORDS.outdated}
        <button
          type="button"
          class="dmg-alt"
          disabled={notice.link !== 'online'}
          onclick={update}>{SHELL_WORDS.update}</button
        >
      </p>
    {/if}
  </div>
  <main
    class="app-body"
    data-beside={beside ? '' : undefined}
    data-front={front}
  >
    {#each bars as bar (bar.region)}
      {@const place = bar.place}
      <div
        data-region={bar.region}
        data-empty={place.kind === 'closed' ? '' : undefined}
        data-first={bar.first ? '' : undefined}
      >
        {#if bar.closable && bar.open}
          <button
            type="button"
            class="dmg-alt"
            data-close
            onclick={(event) =>
              closeToMain(shell, bar.region, event.currentTarget, tick)}
            >{SHELL_WORDS.close}</button
          >
        {/if}
        <!-- Модуль не снимается: чужое место он переживает скрытым. -->
        <div class="app-place" data-place={place.kind}>
          <div class="app-shown">
            <ModulePlace
              connect={(slot) => shell.connect(bar.region, slot)}
              go={shell.follow}
              faults={shell.fault}
              {drafts}
            />
          </div>
          {#if place.kind === 'loading'}
            <div class="dmg-wait" role="status">
              <i></i><i></i><i></i>
              <p>{SHELL_WORDS.loading}</p>
              <p class="dmg-slow">
                {SHELL_WORDS.slow}
                <button
                  type="button"
                  class="dmg-alt"
                  onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                  >{SHELL_WORDS.retry}</button
                >
              </p>
            </div>
          {:else if place.kind === 'waiting'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{SHELL_WORDS.offline}</h1>
              <p class="dmg-sub">{SHELL_WORDS.opens}</p>
            </div>
          {:else if place.kind === 'signIn'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{SHELL_WORDS.signIn}</h1>
              <div>
                <button type="button" class="dmg-go" onclick={toEnter}
                  >{SHELL_WORDS.enter}</button
                >
              </div>
            </div>
          {:else if place.kind === 'failed'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{SHELL_WORDS.unavailable}</h1>
              <p class="dmg-sub">{SHELL_WORDS.later}</p>
              <div>
                <button
                  type="button"
                  class="dmg-go"
                  aria-disabled={notice.link === 'offline'}
                  onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                  >{SHELL_WORDS.retry}</button
                >
              </div>
            </div>
          {:else if place.kind === 'absent'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{SHELL_WORDS.absent}</h1>
              {#if bar.region === 'main'}
                <div>
                  <a class="dmg-go" href="/">{SHELL_WORDS.tasks}</a>
                </div>
              {/if}
            </div>
          {:else if place.kind === 'refused'}
            <!-- В `side` уйти — «Закрыть» над местом. -->
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{place.text}</h1>
              {#if place.note !== undefined}
                <p class="dmg-note" role="status">{place.note}</p>
              {/if}
              {#if place.retry}
                <div>
                  <button
                    type="button"
                    class="dmg-go"
                    aria-disabled={notice.link === 'offline'}
                    onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                    >{SHELL_WORDS.retry}</button
                  >
                </div>
              {/if}
              {#if bar.region === 'main' && current !== '/'}
                <div>
                  <a class={place.retry ? 'dmg-alt' : 'dmg-go'} href="/"
                    >{SHELL_WORDS.tasks}</a
                  >
                </div>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {/each}
    <details class="app-faults">
      <summary>{SHELL_WORDS.faults}</summary>
      <nav aria-label={SHELL_WORDS.faults}>
        {#each menu.trial as item (item.href)}
          <a class="dmg-alt" href={item.href}>{item.label}</a>
        {/each}
      </nav>
    </details>
  </main>
</div>
