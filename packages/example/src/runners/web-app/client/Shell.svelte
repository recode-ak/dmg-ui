<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, PageDrafts } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { APP_BRAND } from '../app-brand.const';
import { MENU_ICONS } from './menu-icons.const';
import { menuOf } from './menu-of';
import { SHELL_WORDS } from './shell-texts.const';
import type { WebAppShell } from './web-app-shell';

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
      {APP_BRAND.name}
    </span>
    <details class="app-me" bind:this={account} open={person === undefined}>
      <summary>{SHELL_WORDS.you}: {person?.name ?? SHELL_WORDS.guest}</summary>
      <div>
        {#each EXAMPLE_PEOPLE as other (other.key)}
          {#if signedOut || other.key !== person?.key}
            <form method="post" action="{WEB_PATHS.enter}{other.key}">
              <button type="submit" class="dmg-alt" data-enter={other.key}>
                {SHELL_WORDS.enter}: {other.name}
              </button>
            </form>
          {/if}
        {/each}
        {#if person !== undefined && !signedOut}
          <button
            type="button"
            class="dmg-alt"
            data-rights
            onclick={changeRights}>{SHELL_WORDS.rights}</button
          >
          <form method="post" action={WEB_PATHS.leave}>
            <button type="submit" class="dmg-alt">{SHELL_WORDS.leave}</button>
          </form>
        {/if}
      </div>
    </details>
  </header>
  <div class="app-strips">
    {#if notice.link === 'offline'}
      <p class="dmg-strip" data-notice="offline">{SHELL_WORDS.offline}</p>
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
  <main
    class="app-body"
    data-beside={beside ? '' : undefined}
    data-front={front}
  >
    {#each bars as bar (bar.region)}
      <div
        data-region={bar.region}
        data-empty={!bar.open && bar.note === undefined ? '' : undefined}
      >
        {#if bar.closable && bar.open}
          <button
            type="button"
            class="dmg-alt"
            data-close
            onclick={() => shell.close(bar.region)}>{SHELL_WORDS.close}</button
          >
        {/if}
        {#if bar.note !== undefined}<p class="dmg-sub">{bar.note}</p>{/if}
        <ModulePlace
          connect={(slot) => shell.connect(bar.region, slot)}
          go={shell.follow}
          faults={shell.fault}
          {drafts}
        />
      </div>
    {/each}
    <nav class="app-faults" aria-label={SHELL_WORDS.faults}>
      {SHELL_WORDS.faults}:
      {#each menu.trial as item (item.href)}
        <a class="dmg-alt" href={item.href}>{item.label}</a>
      {/each}
    </nav>
  </main>
</div>
