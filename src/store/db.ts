export const KEYS = {
  meta: 'key', tracks: 'id', artists: 'id', materials: 'songId', versions: 'id', favorites: 'id',
  progress: 'songId', playlists: 'id', snapshots: 'id', audioMeta: 'songId', audio: 'songId',
} as const;
export type StoreName = keyof typeof KEYS;
export type Op =
  | { s: StoreName; put: object }
  | { s: StoreName; del: string }
  | { s: StoreName; clear: true };

export interface Db {
  persistent: boolean;
  all(s: StoreName): Promise<Record<string, unknown>[]>;
  get(s: StoreName, key: string): Promise<Record<string, unknown> | undefined>;
  /** 同一批寫入在同一個 transaction，全部成功或全部不寫 */
  write(ops: Op[]): Promise<void>;
}

const VERSION = 1;

function openIdb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(name, VERSION);
    // 之後改結構時，依 e.oldVersion 逐版升級，不可清掉既有 store
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) for (const [s, keyPath] of Object.entries(KEYS)) r.result.createObjectStore(s, { keyPath });
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('其他分頁開著舊版本，請先關閉'));
  });
}

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export async function openDb(name = 'kays-thai-songbook'): Promise<Db> {
  try {
    const db = await openIdb(name);
    return {
      persistent: true,
      all: (s) => done(db.transaction(s).objectStore(s).getAll()),
      get: (s, k) => done(db.transaction(s).objectStore(s).get(k)),
      write: (ops) => new Promise((ok, no) => {
        const tx = db.transaction([...new Set(ops.map((o) => o.s))], 'readwrite');
        tx.oncomplete = () => ok();
        tx.onabort = () => no(tx.error ?? new Error('寫入中止'));
        try {
          for (const o of ops) {
            const st = tx.objectStore(o.s);
            if ('put' in o) st.put(o.put);
            else if ('del' in o) st.delete(o.del);
            else st.clear();
          }
        } catch (e) {
          tx.abort();
          no(e);
        }
      }),
    };
  } catch (e) {
    console.warn('IndexedDB 無法使用，改存在記憶體', e);
    return memoryDb();
  }
}

/** 有些內嵌預覽不允許 IndexedDB。這時仍可操作，但畫面會說明資料不會保留。 */
export function memoryDb(): Db {
  const data = Object.fromEntries(Object.keys(KEYS).map((s) => [s, new Map<string, Record<string, unknown>>()])) as Record<StoreName, Map<string, Record<string, unknown>>>;
  return {
    persistent: false,
    all: async (s) => [...data[s].values()],
    get: async (s, k) => data[s].get(k),
    write: async (ops) => {
      for (const o of ops) {
        if ('put' in o) data[o.s].set((o.put as Record<string, string>)[KEYS[o.s]], o.put as Record<string, unknown>);
        else if ('del' in o) data[o.s].delete(o.del);
        else data[o.s].clear();
      }
    },
  };
}
