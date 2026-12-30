import { PageWorker } from './page-worker';

// Вход worker: собирает `page-install.ts` сервера, он же подставляет страницу.

declare const LOST_PAGE: string;
declare const LOST_POLICY: string;

type Waits = { waitUntil(work: Promise<unknown>): void };
type Scope = {
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: 'install', listener: () => void): void;
  addEventListener(type: 'activate', listener: (event: Waits) => void): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
  ): void;
  addEventListener(
    type: 'fetch',
    listener: (event: {
      readonly request: Request;
      respondWith(response: Promise<Response>): void;
    }) => void,
  ): void;
};
const scope = globalThis as unknown as Scope;

const worker = new PageWorker({
  lost: () =>
    new Response(LOST_PAGE, {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': LOST_POLICY,
      },
    }),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
});

// Своего состояния у worker нет: новый сразу заменяет прежний.
scope.addEventListener('install', () => void scope.skipWaiting());
scope.addEventListener('activate', (event) =>
  event.waitUntil(scope.clients.claim()),
);
scope.addEventListener('message', (event) => {
  worker.wait();
  event.ports[0]?.postMessage(null);
});
// `navigationPreload` не включать: адрес мимо worker браузер запросил бы дважды.
scope.addEventListener('fetch', (event) => {
  if (!PageWorker.takes(event.request)) return;
  event.respondWith(worker.answer(() => fetch(event.request)));
});
