<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, PageDrafts } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import { menuOf } from './menu-of';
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
let header: HTMLElement;

const signedOut = $derived(notice.link === 'signed-out');

/** «Войти» — к формам входа в шапке: своя, если вкладка была человеком. */
const toEnter = () => {
  const own = header.querySelector<HTMLButtonElement>(
    `[data-enter="${person?.key}"]`,
  );
  (own ?? header.querySelector<HTMLButtonElement>('[data-enter]'))?.focus();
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

<header class="example-bar" bind:this={header}>
  <span class="example-who">Ты: <strong>{person?.name ?? 'Гость'}</strong></span>
  {#each EXAMPLE_PEOPLE as other (other.key)}
    {#if signedOut || other.key !== person?.key}
      <form class="example-switch" method="post" action="{WEB_PATHS.enter}{other.key}">
        <button type="submit" data-enter={other.key}>Войти: {other.name}</button>
      </form>
    {/if}
  {/each}
  {#if person !== undefined && !signedOut}
    <button type="button" data-rights onclick={changeRights}>Сменить права</button>
    <form class="example-switch" method="post" action={WEB_PATHS.leave}>
      <button type="submit">Выйти</button>
    </form>
  {/if}
</header>
{#if notice.link === 'offline'}
  <p data-notice="offline">Нет связи</p>
{:else if signedOut}
  <p data-notice="signed-out">
    Вход закончился <button type="button" onclick={toEnter}>Войти</button>
  </p>
{/if}
{#if notice.outdated}
  <p data-notice="outdated">
    Вышло обновление
    <button type="button" disabled={notice.link !== 'online'} onclick={update}
      >Обновить</button
    >
  </p>
{/if}
<nav>
  {#each menuOf(passports, viewer) as item (item.href)}
    <a href={item.href}>{item.label}</a>
  {/each}
</nav>
{#each bars as bar (bar.region)}
  <div data-region={bar.region}>
    {#if bar.closable && bar.open}
      <button type="button" data-close onclick={() => shell.close(bar.region)}
        >Закрыть</button
      >
    {/if}
    {#if bar.note !== undefined}<p>{bar.note}</p>{/if}
    <ModulePlace
      connect={(slot) => shell.connect(bar.region, slot)}
      go={shell.follow}
      faults={shell.fault}
      {drafts}
    />
  </div>
{/each}
