<script lang="ts">
import type { PageTheme } from './page-theme';
import type { ThemeChoice } from './theme-choice';

const {
  theme,
  words,
}: {
  theme: Pick<PageTheme, 'choice' | 'choose'>;
  words: {
    readonly theme: string;
    readonly themeSystem: string;
    readonly themeLight: string;
    readonly themeDark: string;
  };
} = $props();

// svelte-ignore state_referenced_locally
let chosen = $state.raw(theme.choice.get());

$effect(() =>
  theme.choice.subscribe((next) => {
    chosen = next;
  }),
);
</script>

<!-- Системный список: на телефоне он открывается своим колесом. -->
<label class="dmg-field app-theme">
  <span>{words.theme}</span>
  <select
    value={chosen}
    onchange={(event) =>
      theme.choose(event.currentTarget.value as ThemeChoice)}
  >
    <option value="system">{words.themeSystem}</option>
    <option value="light">{words.themeLight}</option>
    <option value="dark">{words.themeDark}</option>
  </select>
</label>
