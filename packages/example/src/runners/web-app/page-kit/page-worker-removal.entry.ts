// Снятие worker: прежний уходит у всех, страницы не перезагружаются.
// Своего `fetch` здесь нет — страницы сразу идут в сеть.

type Scope = {
  skipWaiting(): Promise<void>;
  readonly registration: ServiceWorkerRegistration;
  addEventListener(
    type: 'install' | 'activate',
    listener: (event: { waitUntil(work: Promise<unknown>): void }) => void,
  ): void;
};
const scope = globalThis as unknown as Scope;

scope.addEventListener('install', () => void scope.skipWaiting());
scope.addEventListener('activate', (event) =>
  event.waitUntil(scope.registration.unregister()),
);
