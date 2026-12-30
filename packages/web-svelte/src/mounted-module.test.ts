import { describe, expect, it } from 'bun:test';
import {
  MODULE_CONTRACT,
  type ModuleGiven,
  type ModuleHost,
} from 'dmg-ui/web-ui';
import { type FrameEngine, mountedModule } from './mounted-module';

const given = (href: string): ModuleGiven => ({
  app: {
    locale: 'ru',
    timeZone: 'Asia/Almaty',
    theme: 'light',
    link: 'online',
    readOnly: false,
  },
  at: { kind: 'page', region: 'main', href },
  kept: {},
});

const host: ModuleHost = {
  id: 'module-1',
  go: () => {},
  keep: () => {},
  failed: () => {},
};

const probe = () => {
  const log: unknown[] = [];
  const engine: FrameEngine<string, string> = {
    mount: (target, frame) => {
      log.push(['mount', target, frame]);
      return { update: (next) => void log.push(['update', next]) };
    },
    unmount: () => void log.push(['unmount']),
  };
  return { log, code: mountedModule(engine, 'вид', { title: 'Дела' }) };
};

describe('mountedModule — код модуля поверх монтирования', () => {
  it('договор — текущий', () => {
    expect(probe().code.contract).toBe(MODULE_CONTRACT);
  });

  it('show монтирует вид в узел с данным, хозяином и props', () => {
    const { code, log } = probe();

    code.show('узел', given('/a'), host);

    expect(log).toEqual([
      [
        'mount',
        'узел',
        { view: 'вид', extra: { title: 'Дела' }, first: given('/a'), host },
      ],
    ]);
  });

  it('update отдаёт новое данное тому же экземпляру, remove его снимает', () => {
    const { code, log } = probe();
    const shown = code.show('узел', given('/a'), host);

    shown.update(given('/b'));
    shown.remove();

    expect(log.slice(1)).toEqual([['update', given('/b')], ['unmount']]);
  });
});
