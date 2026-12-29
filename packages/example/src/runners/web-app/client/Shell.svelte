<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type { ModulePassport, PageDrafts } from 'dmg-ui/web-ui';
import { EXAMPLE_PEOPLE } from '../../web/common/example-people.const';
import type { ExamplePerson } from '../../web/common/example-people.types';
import { WEB_PATHS } from '../../web/common/web.const';
import type { WebAppShell } from './web-app-shell';

const {
  shell,
  passports,
  drafts,
  person,
}: {
  shell: WebAppShell;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
  /** Вошедший; нет — гость. */
  person: ExamplePerson | undefined;
} = $props();

// svelte-ignore state_referenced_locally
let bars = $state.raw(shell.bars());

$effect(() =>
  shell.watch((next) => {
    bars = next;
  }),
);
</script>

<header class="example-bar">
  <span class="example-who">Ты: <strong>{person?.name ?? 'Гость'}</strong></span>
  {#each EXAMPLE_PEOPLE as other (other.key)}
    {#if other.key !== person?.key}
      <form class="example-switch" method="post" action="{WEB_PATHS.enter}{other.key}">
        <button type="submit">Войти: {other.name}</button>
      </form>
    {/if}
  {/each}
  {#if person !== undefined}
    <form class="example-switch" method="post" action={WEB_PATHS.leave}>
      <button type="submit">Выйти</button>
    </form>
  {/if}
</header>
<nav>
  {#each passports as passport}
    {#each passport.menu as item}<a href={item.href}>{item.label}</a>{/each}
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
