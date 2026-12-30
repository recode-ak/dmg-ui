<script lang="ts">
import type { ModuleSendOutcome, PageForm } from 'dmg-ui/web-ui';
import { tick } from 'svelte';
import FormView from '../../web-app-kit/FormView.svelte';
import LateNote from '../../web-app-kit/LateNote.svelte';
import QuestionView from '../../web-app-kit/QuestionView.svelte';
import RowButton from '../../web-app-kit/RowButton.svelte';
import ScreenNotes from '../../web-app-kit/ScreenNotes.svelte';
import { pickRow, unfold } from '../../web-app-kit/screen-acts';
import type {
  FormModel,
  ItemModel,
  PickModel,
  ScreenModel,
} from '../../web-app-kit/screen-model.types';
import type { ScreenSession } from '../../web-app-kit/screen-session';
import { SCREEN_WORDS } from '../../web-app-kit/screen-texts.const';
import type { ListMemory, ListStep } from './task-list-view.types';
import { TODO_WORDS } from './todo-texts.const';

const {
  model,
  session,
  memory,
}: { model: ScreenModel; session: ScreenSession; memory: ListMemory } =
  $props();

const form = (name: string): FormModel | undefined =>
  model.forms.find((item) => item.name === name);
const create = $derived(form('create'));
const plan = $derived(form('plan'));
const completeSelected = $derived(form('completeSelected'));
const prev = $derived(form('prev'));
const next = $derived(form('next'));

const rows = $derived(model.items?.rows ?? []);
/** Отметка есть только у открытой задачи. */
const open = $derived(rows.filter((row) => row.pick !== undefined));
const done = $derived(rows.filter((row) => row.pick === undefined));
const marked = $derived(open.filter((row) => row.pick?.chosen));
const deal = $derived(open[0]);
const later = $derived(open.slice(1));
/** Ни одну отметку сейчас не поставить — и шаг открывать незачем. */
const unmarkable = $derived(open.every((row) => row.pick?.idle));
const count = $derived(model.facts[0]);
const further = $derived(
  ((model.params as { page?: number } | undefined)?.page ?? 0) > 0,
);

/** Шаг, для которого на экране сейчас есть из чего его собрать. */
const step = $derived.by((): ListStep | undefined => {
  if (memory.step === 'plan') {
    return plan !== undefined && plan.place !== 'none' ? 'plan' : undefined;
  }
  return memory.step === 'several' && open.length > 1 ? 'several' : undefined;
});

// Замечание формы открывает её шаг — иначе его не увидеть.
const planIssues = $derived(plan?.open === true);
$effect(() => {
  if (planIssues) memory.step = 'plan';
});

// Отмеченных не осталось — спрашивать не о чем. Пока «Да» в пути, сеанс
// вопрос не отдаёт.
$effect(() => {
  const about = model.confirm?.yes.name;
  if (about === 'completeSelected' && marked.length === 0) session.decline();
});

// Собрать шаг больше не из чего — он брошен и сам потом не откроется. Пока
// стоит вопрос, действий в модели нет: это не повод.
$effect(() => {
  if (step === undefined && model.confirm === undefined) {
    if (memory.step !== undefined) memory.step = undefined;
  }
});

/**
 * Заметка, что стояла при входе в шаг: она о прежнем деле, и шаг её не
 * показывает. Заметка с кнопкой («Проверить», «Обновить») остаётся.
 */
let before = $state.raw<string | undefined>();
const said = $derived(
  step !== undefined && model.check === undefined && model.note === before
    ? { ...model, note: undefined }
    : model,
);

let area: HTMLElement;

const focus = async (selector: string) => {
  await tick();
  const to =
    area.querySelector<HTMLElement>(selector) ??
    area.querySelector<HTMLElement>('h1');
  to?.focus();
};

const enter = (next: ListStep) => {
  before = model.note;
  memory.step = next;
  void focus('h1');
};

/** Набранное в «Новой задаче» переезжает в поле шага: дважды не набирать. */
const toPlan = () => {
  const typed = create?.fields.find((field) => field.name === 'title');
  const title = typed?.binding.text ?? '';
  if (title !== '') plan?.source.form?.enter('title', title);
  enter('plan');
};

const cancel = async () => {
  const from = step;
  const chosen = from === 'several' ? marked.map((row) => row.pick) : [];
  // Исправленное в шаге возвращается туда, откуда переехало.
  if (from === 'plan') {
    const typed = plan?.fields.find((field) => field.name === 'title');
    create?.source.form?.enter('title', typed?.binding.text ?? '');
  }
  memory.step = undefined;
  await focus(`[data-open="${from}"]`);
  for (const pick of chosen) if (pick !== undefined) await unmark(pick);
};

const unmark = async ({ form, field, value }: PickModel) => {
  form.form?.enter(field, value);
  await session.send(form, value);
};

/** Действие исполнено — шаг пройден. */
const passed = (outcome: ModuleSendOutcome | undefined) =>
  outcome?.kind === 'moved' ||
  outcome?.kind === 'stayed' ||
  outcome?.kind === 'exited';

/** Задача создана — «Новой задаче» раскрытой стоять незачем. */
const creating = {
  send: async (source: PageForm, value?: string) => {
    const outcome = await session.send(source, value);
    if (passed(outcome)) memory.adding = false;
    return outcome;
  },
};

/**
 * То же из раскрытой «Новой задачи»: фокус — на её кнопку. На пределе кнопки
 * нет, и фокус ставит отправка формы.
 */
const folding = {
  send: async (source: PageForm, value?: string) => {
    const outcome = await creating.send(source, value);
    if (passed(outcome)) {
      await tick();
      area.querySelector<HTMLElement>('.app-new > summary')?.focus();
    }
    return outcome;
  },
};

/**
 * Сеанс форм шага: исполненное действие закрывает шаг. Один на отправку и на
 * вопрос — по нему «Отмена» находит кнопку, что спросила.
 */
const stepping = {
  send: async (source: PageForm, value?: string) => {
    before = undefined;
    const outcome = await session.send(source, value);
    if (passed(outcome)) {
      if (source.name === 'plan') {
        create?.source.form?.reset();
        memory.adding = false;
      }
      memory.step = undefined;
    }
    return outcome;
  },
  confirm: async () => {
    before = undefined;
    const outcome = await session.confirm();
    if (passed(outcome)) memory.step = undefined;
    return outcome;
  },
  decline: () => session.decline(),
};
</script>

{#snippet title(row: ItemModel)}
  {#if row.open === undefined}
    {row.title}
  {:else}
    <RowButton button={row.open} {session} />
  {/if}
{/snippet}

{#snippet list(shown: readonly ItemModel[])}
  <ul class="dmg-rows">
    {#each shown as row (row.key)}
      <li>
        <div class="app-pick">
          <p>
            {@render title(row)}
            <small>{row.detail}</small>
          </p>
        </div>
        <LateNote busy={row.open?.busy === true} />
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet names(shown: readonly ItemModel[])}
  <ul class="dmg-rows">
    {#each shown as row (row.key)}
      <li><p>{row.title}</p></li>
    {/each}
  </ul>
{/snippet}

{#snippet cancelButton()}
  <button type="button" class="dmg-alt" onclick={cancel}>
    {SCREEN_WORDS.no}
  </button>
{/snippet}

{#snippet planButton()}
  {#if plan !== undefined && plan.place !== 'none'}
    <button type="button" class="dmg-alt" data-open="plan" onclick={toPlan}>
      {TODO_WORDS.plan}
    </button>
  {/if}
{/snippet}

<!-- Нельзя добавить — на месте формы сказано почему. -->
{#snippet refused(why: string)}
  <div class="app-why">
    <b>{TODO_WORDS.add}</b>
    <small data-why="create">{why}</small>
  </div>
{/snippet}

{#snippet adding()}
  {#if create !== undefined}
    {#if create.button.why !== undefined}
      {@render refused(create.button.why)}
    {:else}
      <details
        class="dmg-fold app-new"
        open={memory.adding}
        use:unfold={create.open}
        ontoggle={(event) => {
          memory.adding = event.currentTarget.open;
        }}
      >
        <summary class="dmg-even">{TODO_WORDS.add}</summary>
        <FormView item={{ ...create, place: 'folded' }} session={folding}>
          {@render planButton()}
        </FormView>
      </details>
    {/if}
  {/if}
{/snippet}

{#snippet paging()}
  {#each [prev, next] as item (item?.name)}
    {#if item !== undefined && item.place !== 'none'}
      <FormView {item} {session} />
    {/if}
  {/each}
{/snippet}

<section class="app-screen" data-screen={model.screen} bind:this={area}>
  <ScreenNotes model={said} {session} />
  {#if model.confirm !== undefined}
    <div class="app-screen">
      <QuestionView
        question={{
          ...model.confirm,
          label: TODO_WORDS.completeAsk(marked.length),
          description: TODO_WORDS.noWayBack(marked.length),
          yes: {
            ...model.confirm.yes,
            label: TODO_WORDS.complete(marked.length),
          },
        }}
        session={stepping}
        whole
      >
        {@render names(marked)}
      </QuestionView>
    </div>
  {:else if step === 'several'}
    <div class="app-screen">
      <h1 class="dmg-say" tabindex="-1">{TODO_WORDS.whatDone}</h1>
      <ul class="dmg-rows">
        {#each open as row (row.key)}
          <li>
            <div class="app-pick">
              {#if row.pick !== undefined}
                {@const pick = row.pick}
                <label class="dmg-pick">
                  <input
                    type="checkbox"
                    aria-label={pick.label}
                    checked={pick.chosen}
                    disabled={pick.idle}
                    onchange={(event) =>
                      pickRow(session, pick, event.currentTarget)}
                  />
                </label>
              {/if}
              <p>{row.title}<small>{row.detail}</small></p>
            </div>
          </li>
        {/each}
      </ul>
      <div class="dmg-acts">
        {#if completeSelected !== undefined}
          {#if completeSelected.place === 'none'}
            <p class="dmg-sub" data-why="completeSelected">
              {completeSelected.button.why}
            </p>
          {:else}
            <FormView
              item={{
                ...completeSelected,
                place: 'primary',
                button: {
                  ...completeSelected.button,
                  label: TODO_WORDS.complete(marked.length),
                },
              }}
              session={stepping}
            />
          {/if}
        {/if}
        {@render cancelButton()}
      </div>
    </div>
  {:else if step === 'plan' && plan !== undefined}
    <div class="app-beside">
      <div class="app-screen">
        <h1 class="dmg-say" tabindex="-1">{TODO_WORDS.planTitle}</h1>
        <p class="dmg-sub">{TODO_WORDS.planNote}</p>
        <FormView item={{ ...plan, place: 'primary' }} session={stepping}>
          {@render cancelButton()}
        </FormView>
      </div>
      {#if open.length > 0}
        <div class="app-aside">
          <section>
            <h2 class="dmg-part">{TODO_WORDS.already}</h2>
            {@render list(open)}
          </section>
        </div>
      {/if}
    </div>
  {:else if further}
    <div class="app-screen">
      <h1 class="dmg-say" tabindex="-1">{TODO_WORDS.done}</h1>
      {@render list(rows)}
      {@render paging()}
    </div>
  {:else if deal === undefined}
    <div class={done.length > 0 ? 'app-beside' : undefined}>
      <div class="app-screen">
        <p class="dmg-sub">{TODO_WORDS.nothingOpen}</p>
        <h1 class="dmg-say" tabindex="-1">{TODO_WORDS.what}</h1>
        {#if create !== undefined}
          {#if create.button.why !== undefined}
            {@render refused(create.button.why)}
          {:else}
            <FormView
              item={{ ...create, place: 'primary' }}
              session={creating}
            >
              {@render planButton()}
            </FormView>
          {/if}
        {/if}
      </div>
      {#if done.length > 0}
        <div class="app-aside">
          <section>
            <h2 class="dmg-part">{TODO_WORDS.done}</h2>
            {@render list(done)}
            {@render paging()}
          </section>
        </div>
      {/if}
    </div>
  {:else}
    <div class="app-beside">
      <div class="app-screen app-deal">
        <p class="dmg-sub">{TODO_WORDS.now}</p>
        <h1 class="dmg-say" tabindex="-1">{deal.title}</h1>
        <p class="dmg-sub">{deal.detail}</p>
        <div class="dmg-acts">
          {#each deal.actions as button (button.key)}
            <RowButton {button} {session} look="dmg-go" />
          {/each}
          {#if deal.open !== undefined}
            <RowButton
              button={{ ...deal.open, label: TODO_WORDS.open }}
              {session}
            />
          {/if}
          <LateNote busy={deal.actions.some((button) => button.busy)} />
        </div>
      </div>
      <div class="app-aside">
        {#if later.length > 0}
          <section>
            <div class="app-head">
              <h2 class="dmg-part">{TODO_WORDS.later}</h2>
              <button
                type="button"
                class="dmg-alt"
                data-open="several"
                aria-disabled={unmarkable ? 'true' : undefined}
                onclick={() => unmarkable || enter('several')}
              >
                {TODO_WORDS.several}
              </button>
            </div>
            {@render list(later)}
          </section>
        {/if}
        {@render adding()}
        {#if count !== undefined}
          <details class="dmg-fold">
            <summary>{count.label}: {count.text}</summary>
            {@render list(done)}
            {@render paging()}
          </details>
        {/if}
      </div>
    </div>
  {/if}
</section>
