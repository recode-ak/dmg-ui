import { describe, expect, it } from 'bun:test';
import { SvelteBuild } from './svelte-build';

describe('SvelteBuild — компиляция .svelte в сборке клиента', () => {
  it('код компонента — модуль, стили копятся отдельно', () => {
    const build = new SvelteBuild();

    const code = build.compile(
      '<script lang="ts">const a: string = "x";</script><p>{a}</p><style>p { color: red }</style>',
      '/x/View.svelte',
    );

    expect(code).toContain('svelte/internal/client');
    expect(build.styles()).toContain('color: red');
  });

  it('компонент без стилей ничего не добавляет', () => {
    const build = new SvelteBuild();

    build.compile('<p>x</p>', '/x/View.svelte');

    expect(build.styles()).toBe('');
  });
});
