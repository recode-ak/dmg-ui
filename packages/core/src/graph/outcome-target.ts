import { Address } from '../address/address';
import { ExitAddress } from '../address/exit-address';
import type { AnyScreenDef } from '../manifest/screen-def.types';
import type { OutcomeAfter } from '../manifest/story-def.types';

/** Экран цели исхода для графа: адрес и адрес по данным выхода — их экран. */
export const OutcomeTarget = {
  /** Экран цели; `back`, `home` и цели нет — `undefined`. */
  screenOf(after: OutcomeAfter | undefined): AnyScreenDef | undefined {
    return after instanceof Address || after instanceof ExitAddress
      ? after.screen
      : undefined;
  },
} as const;
