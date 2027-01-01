import { describe, expect, it } from 'bun:test';
import type { AddressJson } from 'dmg-ui';
import type { PageRegionName, RegionBar, RegionPlace } from 'dmg-ui/web-ui';
import { watchTurns } from './page-turn';

// Документ, узлы и кадры — подставные: DOM в тестах нет. Настоящий фокус и
// прокрутка — в `browser/example-web-app-shell.browser.test.ts`.

const APP = 'Задачник';

type Options = FocusOptions | undefined;

/** Узел страницы: тег, область, виден ли и что с фокусом делали. */
type Node = ReturnType<typeof node>;

const node = (
  page: { activeElement: unknown; body: unknown },
  tagName: string,
  region?: PageRegionName,
) => {
  const own = {
    tagName,
    region,
    isConnected: true,
    visible: true,
    tabIndex: undefined as number | undefined,
    focused: [] as Options[],
    blurred: 0,
    hasAttribute: () => own.tabIndex !== undefined,
    checkVisibility: () => own.visible,
    closest: (selector: string) =>
      selector === `[data-region="${region}"]` ? {} : null,
    matches: () => tagName === 'INPUT',
    focus: (options?: FocusOptions) => {
      own.focused.push(options);
      page.activeElement = own;
    },
    blur: () => {
      own.blurred += 1;
      page.activeElement = page.body;
    },
    /** Узел снят со страницы: браузер уводит фокус на `body`. */
    drop: () => {
      own.isConnected = false;
      if (page.activeElement === own) page.activeElement = page.body;
    },
  };
  return own;
};

const bar = (
  region: PageRegionName,
  front: boolean,
  kind: RegionPlace['kind'],
): RegionBar => ({
  region,
  front,
  open: true,
  closable: region !== 'main',
  place: { kind } as RegionPlace,
  first: false,
  href: undefined,
});

const screen = (name: string, id = 1) =>
  ({ screen: name, params: { id } }) as unknown as AddressJson;

const LABELS: Record<string, string> = {
  tasks: 'Задачи',
  card: 'Задача',
  news: 'Объявления',
};

const stage = () => {
  const body = { tagName: 'BODY' };
  const page = {
    title: APP,
    body,
    activeElement: body as unknown,
    headings: [] as Node[],
    querySelectorAll: (selector: string) =>
      page.headings.filter(
        (each) =>
          each.isConnected && selector === `[data-region="${each.region}"] h1`,
      ),
  };
  const listeners = new Map<string, () => void>();
  const frames: ((time: number) => void)[] = [];
  let time = 0;
  const addresses = new Map<PageRegionName, AddressJson>();
  let listener: (bars: readonly RegionBar[]) => void = () => {};
  let watched = true;
  const stop = watchTurns({
    browser: {
      document: page,
      addEventListener: (type: string, run: () => void) => {
        listeners.set(type, run);
      },
      removeEventListener: (type: string) => {
        listeners.delete(type);
      },
      requestAnimationFrame: (run: (time: number) => void) => frames.push(run),
    } as unknown as Window,
    shell: {
      watch: (told) => {
        listener = told;
        return () => {
          watched = false;
        };
      },
    },
    address: (region) => addresses.get(region),
    label: (address) => LABELS[(address as { screen: string }).screen],
  });
  /** `count` кадров через `ms`: каждый — и всё, что ждало его. */
  const frame = async (count = 1, ms = 20) => {
    for (let n = 0; n < count; n += 1) {
      time += ms;
      for (const run of frames.splice(0)) run(time);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  /** Область впереди показывает `address` в состоянии `kind`. */
  const show = (
    address: AddressJson | undefined,
    kind: RegionPlace['kind'] = 'shown',
    region: PageRegionName = 'main',
  ) => {
    if (address !== undefined) addresses.set(region, address);
    else addresses.delete(region);
    listener([bar(region, true, kind)]);
  };
  const heading = (region: PageRegionName = 'main') => {
    const added = node(page, 'H1', region);
    page.headings.push(added);
    return added;
  };
  const make = (tag: string, region?: PageRegionName) =>
    node(page, tag, region);
  return {
    page,
    listeners,
    frames,
    frame,
    show,
    heading,
    make,
    stop,
    watched: () => watched,
  };
};

/** Страница на списке задач; фокус на `body`. */
const opened = () => {
  const rig = stage();
  rig.show(screen('tasks'));
  return rig;
};

describe('watchTurns — заголовок вкладки', () => {
  it('label экрана впереди и название приложения', () => {
    const rig = opened();

    expect(rig.page.title).toBe('Задачи — Задачник');
    rig.show(screen('news'));

    expect(rig.page.title).toBe('Объявления — Задачник');
  });

  it('пока место loading — прежний', () => {
    const rig = opened();

    rig.show(screen('news'), 'loading');

    expect(rig.page.title).toBe('Задачи — Задачник');
  });

  it('«нет такой» на адресе чужого экрана — одно название', () => {
    const rig = opened();

    rig.show(screen('news'), 'absent');

    expect(rig.page.title).toBe(APP);
  });

  it('адреса нет — одно название', () => {
    const rig = opened();

    rig.show(undefined, 'absent');

    expect(rig.page.title).toBe(APP);
  });
});

describe('watchTurns — фокус после поворота', () => {
  it('первая загрузка — только заголовок вкладки', async () => {
    const rig = stage();
    const h1 = rig.heading();

    rig.show(screen('tasks'));
    await rig.frame(3);

    expect(h1.focused).toEqual([]);
    expect(rig.frames).toEqual([]);
  });

  it.each([
    ['экран обновился сам', () => screen('tasks')],
    ['тот же адрес после loading', () => screen('tasks')],
  ])('%s — не поворот', async (name, address) => {
    const rig = opened();
    const h1 = rig.heading();

    if (name.includes('loading')) rig.show(address(), 'loading');
    rig.show(address());
    await rig.frame(3);

    expect(h1.focused).toEqual([]);
  });

  it('новый экран — фокус на видимый h1 области впереди с tabindex -1', async () => {
    const rig = opened();
    const hidden = rig.heading('side');
    hidden.visible = false;
    const other = rig.heading('main');
    const h1 = rig.heading('side');
    const link = rig.make('A');
    link.focus();

    rig.show(screen('card'), 'shown', 'side');
    await rig.frame();

    expect(rig.page.activeElement).toBe(h1);
    expect(h1.tabIndex).toBe(-1);
    expect(h1.focused).toEqual([{ preventScroll: false }]);
    expect(hidden.focused).toEqual([]);
    expect(other.focused).toEqual([]);
  });

  it('свой tabindex не переписывается', async () => {
    const rig = opened();
    const h1 = rig.heading();
    h1.tabIndex = 0;

    rig.show(screen('news'));
    await rig.frame();

    expect(h1.tabIndex).toBe(0);
  });

  it('заголовка ещё нет — ждёт кадрами, не дольше 5 с', async () => {
    const rig = opened();
    rig.show(screen('news'));
    await rig.frame(249);
    const h1 = rig.heading();
    await rig.frame();
    expect(rig.page.activeElement).toBe(h1);

    rig.show(screen('card'));
    h1.drop();
    await rig.frame(251);
    const late = rig.heading();
    await rig.frame(5);

    expect(late.focused).toEqual([]);
    expect(rig.frames).toEqual([]);
  });

  it('частые кадры времени не сокращают: заголовок на четвёртой секунде берётся', async () => {
    const rig = opened();
    rig.show(screen('news'));
    await rig.frame(480, 8);
    const h1 = rig.heading();

    await rig.frame(1, 8);

    expect(rig.page.activeElement).toBe(h1);
  });

  it('скрытая вкладка ожидание не тратит: долгий кадр — не больше 100 мс', async () => {
    const rig = opened();
    rig.show(screen('news'));
    await rig.frame();
    await rig.frame(1, 60_000);
    const h1 = rig.heading();

    await rig.frame();

    expect(rig.page.activeElement).toBe(h1);
  });

  it('после popstate — preventScroll; следующий переход снова прокручивает', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.show(screen('news'));
    await rig.frame(40);

    rig.listeners.get('popstate')?.();
    rig.show(screen('tasks'));
    await rig.frame(40);
    rig.show(screen('news'));
    await rig.frame(40);

    expect(h1.focused).toEqual([
      { preventScroll: false },
      { preventScroll: true },
      { preventScroll: false },
    ]);
  });

  it('popstate без поворота не держится после нажатия человека', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.listeners.get('popstate')?.();
    rig.listeners.get('click')?.();

    rig.show(screen('news'));
    await rig.frame();

    expect(h1.focused).toEqual([{ preventScroll: false }]);
  });

  it('поле ввода с фокусом не трогается', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.make('INPUT').focus();

    rig.show(screen('news'));
    await rig.frame(3);

    expect(h1.focused).toEqual([]);
  });

  it('живая кнопка самой новой области держит фокус', async () => {
    const rig = opened();
    const h1 = rig.heading();
    const button = rig.make('BUTTON', 'main');
    button.focus();

    rig.show(screen('news'));
    await rig.frame(3);

    expect(rig.page.activeElement).toBe(button);
    expect(h1.focused).toEqual([]);
  });

  it('кнопка другой области фокуса не держит', async () => {
    const rig = opened();
    const h1 = rig.heading('side');
    rig.make('BUTTON', 'main').focus();

    rig.show(screen('card'), 'shown', 'side');
    await rig.frame();

    expect(rig.page.activeElement).toBe(h1);
  });

  it('фокус, поставленный с начала поворота, не отбирается', async () => {
    const rig = opened();
    const h1 = rig.heading();

    rig.show(screen('news'));
    const taken = rig.make('A');
    taken.focus();
    await rig.frame(3);

    expect(rig.page.activeElement).toBe(taken);
    expect(h1.focused).toEqual([]);
  });

  it('тот же h1 под новым адресом — blur и снова focus', async () => {
    const rig = opened();
    const h1 = rig.heading();
    h1.focus();

    rig.show(screen('tasks', 2));
    await rig.frame();

    expect(h1.blurred).toBe(1);
    expect(h1.focused).toHaveLength(2);
    expect(rig.page.activeElement).toBe(h1);
  });

  it('заголовок снят со страницы за полсекунды — фокус на новый', async () => {
    const rig = opened();
    const first = rig.heading();
    rig.show(screen('news'));
    await rig.frame(10);

    first.drop();
    const second = rig.heading();
    await rig.frame(2);

    expect(rig.page.activeElement).toBe(second);
  });

  it('заголовок на месте, а фокус ушёл на body — увёл человек', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.show(screen('news'));
    await rig.frame(2);

    h1.blur();
    await rig.frame(40);

    expect(h1.focused).toHaveLength(1);
    expect(rig.frames).toEqual([]);
  });

  it('фокус уведён на другой узел — даже назад, откуда начали, — не отбирается', async () => {
    const rig = opened();
    const h1 = rig.heading();
    const link = rig.make('A');
    link.focus();
    rig.show(screen('news'));
    await rig.frame(2);

    link.focus();
    await rig.frame(40);

    expect(rig.page.activeElement).toBe(link);
    expect(h1.focused).toHaveLength(1);
  });

  it('продержав полсекунды, держать перестаёт', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.show(screen('news'));
    await rig.frame(27);

    h1.drop();
    const next = rig.heading();
    await rig.frame(3);

    expect(next.focused).toEqual([]);
    expect(rig.frames).toEqual([]);
  });

  it('новый поворот отменяет прежнее ожидание', async () => {
    const rig = opened();
    rig.show(screen('news'));
    rig.show(screen('card'), 'shown', 'side');
    const main = rig.heading('main');
    const side = rig.heading('side');

    await rig.frame(3);

    expect(main.focused).toEqual([]);
    expect(rig.page.activeElement).toBe(side);
  });
});

describe('watchTurns — тот же адрес: waiting стал shown', () => {
  const waiting = () => {
    const rig = opened();
    const own = rig.heading();
    rig.show(screen('news'), 'waiting');
    return { rig, own };
  };

  it('фокус пропал — на h1', async () => {
    const { rig, own } = waiting();
    await rig.frame(40);
    own.drop();
    const section = rig.heading();

    rig.show(screen('news'), 'loading');
    rig.show(screen('news'));
    await rig.frame();

    expect(rig.page.activeElement).toBe(section);
  });

  it('фокус был на прежнем h1 — на новый', async () => {
    const { rig, own } = waiting();
    await rig.frame(40);

    rig.show(screen('news'));
    own.drop();
    const section = rig.heading();
    await rig.frame();

    expect(rig.page.activeElement).toBe(section);
  });

  it.each(['failed', 'refused', 'signIn', 'absent'] as const)(
    'связь кончилась видом %s — фокус тоже на h1',
    async (kind) => {
      const { rig, own } = waiting();
      await rig.frame(40);

      rig.show(screen('news'), kind);
      own.drop();
      const said = rig.heading();
      await rig.frame();

      expect(rig.page.activeElement).toBe(said);
    },
  );

  it('фокус в меню не трогается', async () => {
    const { rig } = waiting();
    await rig.frame(40);
    const link = rig.make('A');
    link.focus();

    rig.show(screen('news'));
    await rig.frame(3);

    expect(rig.page.activeElement).toBe(link);
  });

  it('shown после не-waiting (сам обновился) — не поворот', async () => {
    const rig = opened();
    const h1 = rig.heading();
    rig.show(screen('tasks'), 'failed');

    rig.show(screen('tasks'));
    await rig.frame(3);

    expect(h1.focused).toEqual([]);
  });
});

describe('watchTurns — отписка', () => {
  it('снимает слежение и popstate', () => {
    const rig = opened();

    rig.stop();

    expect(rig.watched()).toBe(false);
    expect([...rig.listeners.keys()]).toEqual([]);
  });
});
