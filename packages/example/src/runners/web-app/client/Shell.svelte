<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, ModuleShell, PageDrafts } from 'dmg-ui/web-ui';
import { tick } from 'svelte';
import { pageLabel } from '../../../frontend/web-app-kit/screen-model';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { APP_BRAND } from '../app-brand.const';
import {
  closeToMain,
  hideToHeading,
  openToHeading,
  retryToHeading,
} from '../page-kit/shell-focus';
import { MENU_ICONS } from './menu-icons.const';
import { menuOf } from './menu-of';
import { SHELL_WORDS } from './shell-texts.const';

const {
  shell,
  passports,
  drafts,
  person,
  changeRights,
  leave,
  update,
}: {
  shell: ModuleShell<HTMLElement>;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
  /** Вошедший; нет — гость. */
  person: ExamplePerson | undefined;
  /** Учебное: меняет право администратора себе; в продукте так нельзя. */
  changeRights(): void;
  /** «Выйти»: форма — запасной путь, если запрос не прошёл. */
  leave(form: HTMLFormElement): void;
  /** Взять новый выпуск: перезагрузка страницы. */
  update(): void;
} = $props();

// svelte-ignore state_referenced_locally
let bars = $state.raw(shell.bars());
// svelte-ignore state_referenced_locally
let notice = $state.raw(shell.notice());
let account: HTMLDetailsElement;
/** «Выйти» нажато: ответа ждут до нескольких секунд, уходит вся вкладка. */
let leaving = $state(false);

const signedOut = $derived(notice.link === 'signed-out');
const menu = $derived(menuOf(passports));
/** Имя пункта меню, ведущего по адресу. */
const menuName = (href: string | undefined) =>
  menu.main.find((item) => item.href === href?.split('?')[0])?.label;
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

/** Кадр после отрисовки каркаса: разделы успевают нарисоваться. */
const frame = async () => {
  await tick();
  await new Promise(requestAnimationFrame);
};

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

<svelte:window onkeydown={closeOnEscape} onclickcapture={closeOutside} />

{#snippet enter(other: ExamplePerson, look: 'dmg-alt' | 'dmg-even')}
  <form method="post" action="{WEB_PATHS.enter}{other.key}">
    <button
      type="submit"
      class={look}
      data-enter={other.key}
      disabled={notice.link === 'offline'}
    >
      {person === undefined
        ? `${SHELL_WORDS.iam} ${other.name}`
        : `${SHELL_WORDS.enter}: ${other.name}`}
    </button>
  </form>
{/snippet}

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
            {@render enter(other, 'dmg-alt')}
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
    <!-- Всегда в разметке: программы чтения объявляют появившееся внутри. -->
    <div role="status">
      {#each notice.leftActs as act (JSON.stringify(act))}
        <p class="dmg-strip" data-notice="left-act">
          <span
            >«{pageLabel(act.action)}», «{pageLabel(act.screen)}». {act.text}</span
          >
          <!-- Без входа открывать нечем. -->
          {#if !signedOut}
            <button
              type="button"
              class="dmg-alt"
              data-left="open"
              onclick={(event) =>
                openToHeading(shell, act, event.currentTarget, frame)}
              >{SHELL_WORDS.open}</button
            >
          {/if}
          <button
            type="button"
            class="dmg-alt"
            data-left="hide"
            onclick={(event) =>
              hideToHeading(
                shell,
                act,
                front ?? 'main',
                event.currentTarget,
                tick,
              )}>{SHELL_WORDS.hide}</button
          >
        </p>
      {/each}
    </div>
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
            {@const name = menuName(bar.href)}
            <div class="app-screen">
              {#if name !== undefined}<p class="dmg-sub">{name}</p>{/if}
              <h1 class="dmg-say" tabindex="-1">{SHELL_WORDS.signIn}</h1>
              <p class="dmg-sub">{SHELL_WORDS.demo}</p>
              <!-- Равный выбор: ни одна не главная. -->
              <div class="dmg-acts">
                {#each EXAMPLE_PEOPLE as other (other.key)}
                  {@render enter(other, 'dmg-even')}
                {/each}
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
              <div class="dmg-acts">
                {#if place.retry}
                  <button
                    type="button"
                    class="dmg-go"
                    aria-disabled={notice.link === 'offline'}
                    onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                    >{SHELL_WORDS.retry}</button
                  >
                {/if}
                {#if bar.region === 'main' && current !== '/'}
                  <a class={place.retry ? 'dmg-alt' : 'dmg-go'} href="/"
                    >{SHELL_WORDS.tasks}</a
                  >
                {/if}
              </div>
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
