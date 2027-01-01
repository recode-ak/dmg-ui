<script lang="ts">
import { ModulePlace } from 'dmg-ui/web-svelte';
import type {
  ModulePassport,
  ModuleShell,
  PageDrafts,
  PageNotice,
  ViewSource,
} from 'dmg-ui/web-ui';
import { type Snippet, tick } from 'svelte';
import { pageLabel } from '../../../frontend/web-app-kit/screen-model';
import type { LinkState } from './link-press';
import NoteStrip from './NoteStrip.svelte';
import type { PageWords } from './page-words.types';
import {
  closeToMain,
  hideToHeading,
  openToHeading,
  retryToHeading,
} from './shell-focus';

const {
  shell,
  passports,
  drafts,
  words,
  link,
  update,
  top,
  enter,
  signIn,
  after,
}: {
  shell: ModuleShell<HTMLElement>;
  passports: readonly ModulePassport[];
  drafts: PageDrafts;
  words: PageWords;
  /** Слова о связи после нажатия без неё (`openPage`). */
  link: ViewSource<LinkState>;
  /** Перезагрузка страницы: взять новый выпуск или не приехавший код. */
  update(): void;
  /** Шапка: знак, меню, человек; путь открытого экрана и связь. */
  top: Snippet<[string | undefined, PageNotice]>;
  /** Кнопка входа в полосе «Вход закончился». */
  enter?: Snippet;
  /** Как войти — под «Войди, чтобы открыть». */
  signIn?: Snippet<[PageNotice]>;
  /** Под областями. */
  after?: Snippet;
} = $props();

// svelte-ignore state_referenced_locally
let bars = $state.raw(shell.bars());
// svelte-ignore state_referenced_locally
let notice = $state.raw(shell.notice());
// svelte-ignore state_referenced_locally
let pressed = $state.raw(link.get());

/** Имя пункта меню, ведущего по адресу. */
const menuName = (href: string | undefined) =>
  passports
    .flatMap((passport) => passport.menu)
    .find((item) => item.href === href?.split('?')[0])?.label;
/** Путь `main` без строки запроса: по нему отмечен пункт меню. */
const current = $derived(
  bars.find((bar) => bar.region === 'main')?.href?.split('?')[0],
);
const beside = $derived(bars.some((bar) => bar.closable && bar.open));
const front = $derived(bars.find((bar) => bar.front)?.region);

/** Слова места модуля — из слов каркаса: своих у пакета на странице нет. */
// svelte-ignore state_referenced_locally
const placeTexts = {
  loading: words.loading,
  failed: `${words.unavailable}. ${words.later}`,
  retry: words.retry,
  waiting: `${words.offline}. ${words.opens}`,
  signedOut: words.signIn,
  slow: words.slow,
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
  link.subscribe((next) => {
    pressed = next;
  }),
);

$effect(() =>
  shell.watch((next) => {
    bars = next;
  }),
);
</script>

<div class="app">
  {@render top(current, notice)}
  <div class="app-strips">
    <!-- Всегда в разметке: программы чтения объявляют появившееся внутри. -->
    <div role="status">
      {#if notice.link === 'offline'}
        <!-- После нажатия полоса видна сразу: без `data-late`. -->
        <p
          class="dmg-strip"
          data-notice="offline"
          data-late={pressed === 'trying' || pressed === 'failed'
            ? undefined
            : ''}
        >
          {#if pressed === 'trying'}
            {words.trying}
          {:else if notice.since === undefined}
            {words.offline}
          {:else}
            {words.offline}. {words.dataAt}
            {notice.since}
          {/if}
        </p>
      {:else if notice.link === 'signed-out'}
        <p class="dmg-strip" data-notice="signed-out">
          {words.signedOut}
          {@render enter?.()}
        </p>
      {:else if pressed === 'unsent'}
        <p class="dmg-strip" data-notice="unsent">{words.unsent}</p>
      {/if}
      {#if notice.outdated}
        <p class="dmg-strip" data-notice="outdated">
          {words.outdated}
          <button
            type="button"
            class="dmg-alt"
            disabled={notice.link !== 'online'}
            onclick={update}>{words.update}</button
          >
        </p>
      {/if}
      <!-- Ключ без `text`: слова строки меняются со связью. -->
      {#each notice.leftActs as act (JSON.stringify([act.region, act.address, act.action]))}
        <p class="dmg-strip" data-notice="left-act">
          <span
            >«{pageLabel(act.action)}» {words.onScreen} «{pageLabel(act.screen)}». {act.text}</span
          >
          <!-- Без связи и без входа открывать нечем. -->
          {#if notice.link === 'online'}
            <button
              type="button"
              class="dmg-alt"
              data-left="open"
              onclick={(event) =>
                openToHeading(shell, act, event.currentTarget, frame)}
              >{words.open}</button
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
              )}>{words.hide}</button
          >
        </p>
      {/each}
    </div>
  </div>
  <NoteStrip {shell} {notice} {words} front={front ?? 'main'} {frame} />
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
            >{words.close}</button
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
              texts={placeTexts}
            />
          </div>
          {#if place.kind === 'loading'}
            <div class="dmg-wait" role="status">
              <i></i><i></i><i></i>
              <p>{words.loading}</p>
              <p class="dmg-slow">
                {words.slow}
                <button
                  type="button"
                  class="dmg-alt"
                  onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                  >{words.retry}</button
                >
              </p>
            </div>
          {:else if place.kind === 'waiting'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{words.offline}</h1>
              <p class="dmg-sub">{words.opens}</p>
            </div>
          {:else if place.kind === 'signIn'}
            {@const name = menuName(bar.href)}
            <div class="app-screen">
              {#if name !== undefined}<p class="dmg-sub">{name}</p>{/if}
              <h1 class="dmg-say" tabindex="-1">{words.signIn}</h1>
              {@render signIn?.(notice)}
            </div>
          {:else if place.kind === 'failed'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{words.unavailable}</h1>
              <p class="dmg-sub">{words.later}</p>
              <div>
                <!-- Не `shell.retry`: неудачный `import()` браузер помнит до
                перезагрузки. Без связи вместо страницы была бы его ошибка. -->
                <button
                  type="button"
                  class="dmg-go"
                  aria-disabled={notice.link === 'offline'}
                  onclick={() => {
                    if (notice.link !== 'offline') update();
                  }}>{words.retry}</button
                >
              </div>
            </div>
          {:else if place.kind === 'absent'}
            <div class="app-screen">
              <h1 class="dmg-say" tabindex="-1">{words.absent}</h1>
              {#if bar.region === 'main'}
                <div>
                  <a class="dmg-go" href="/">{words.home}</a>
                </div>
              {/if}
            </div>
          {:else if place.kind === 'refused'}
            <!-- В `side` уйти — «Закрыть» над местом. -->
            <div class="app-screen">
              <!-- Чтение не ответило: текст ошибки общий, говорит приложение. -->
              <h1 class="dmg-say" tabindex="-1">
                {place.retry ? words.unavailable : place.text}
              </h1>
              {#if place.retry}<p class="dmg-sub">{words.later}</p>{/if}
              {#if place.note !== undefined}
                <p class="dmg-note" role="status">{pageLabel(place.note)}</p>
              {/if}
              <div class="dmg-acts">
                {#if place.retry}
                  <button
                    type="button"
                    class="dmg-go"
                    aria-disabled={notice.link === 'offline'}
                    onclick={(event) =>
                    retryToHeading(shell, bar.region, event.currentTarget, frame)}
                    >{words.retry}</button
                  >
                {/if}
                {#if bar.region === 'main' && current !== '/'}
                  <a class={place.retry ? 'dmg-alt' : 'dmg-go'} href="/"
                    >{words.home}</a
                  >
                {/if}
              </div>
            </div>
          {/if}
        </div>
      </div>
    {/each}
    {@render after?.()}
  </main>
</div>
