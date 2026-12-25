import { ExternalUrl } from '../address/external-url';

/** Адрес ссылки строки с оформлением: только тот, что безопасно открыть. */
export const MarkedLink = {
  isSafe(address: string): boolean {
    return ExternalUrl.isSafe(address);
  },
} as const;
