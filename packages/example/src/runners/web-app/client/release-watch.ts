import type { WhoAmI } from './who-am-i';

/**
 * Выпуск страницы — из первого ответа `/_me`; другой выпуск в следующих —
 * вышло обновление. Сама страница не перезагружается: решает человек (D-UI-240).
 */
export class ReleaseWatch {
  private release: string | undefined;
  private told = false;

  constructor(private readonly outdated: () => void) {}

  see(me: WhoAmI): void {
    if (me.kind !== 'answer') return;
    this.release ??= me.release;
    if (this.told || me.release === this.release) return;
    this.told = true;
    this.outdated();
  }
}
