/* What the page keeps between visits, in this browser only (IndexedDB): each project's plan and the
   files you added to it, and your own mascot. Nothing leaves the computer. */
const DB = "flipbook";
const STORE = "kept";

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (d) =>
      new Promise<T>((res, rej) => {
        const r = f(d.transaction(STORE, mode).objectStore(STORE));
        r.onsuccess = () => res(r.result as T);
        r.onerror = () => rej(r.error);
      }),
  );
}

export const get = <T>(key: string) => run<T | undefined>("readonly", (s) => s.get(key)).catch(() => undefined);
export const put = (key: string, value: unknown) => run<void>("readwrite", (s) => s.put(value, key)).catch(() => {});
export const del = (key: string) => run<void>("readwrite", (s) => s.delete(key)).catch(() => {});

/** the keys starting with `prefix` */
export const keys = (prefix: string) =>
  run<IDBValidKey[]>("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "￿"))).then(
    (k) => k.map(String),
    () => [] as string[],
  );
