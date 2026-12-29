/** Что черновикам нужно от окна: типов DOM пакет не подключает. */
export type PageBrowserStorageWindow = {
  readonly sessionStorage: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
};
