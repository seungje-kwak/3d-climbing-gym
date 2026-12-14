// 시연 모드(목)의 파일 저장소: 브라우저 IndexedDB. 못 쓰는 곳(샌드박스 프레임 등)에서는 메모리
const DB_NAME = 'fb-mock-files';
const STORE = 'files';
const memory = new Map<string, Blob>();
const urls = new Map<string, string>();

let opening: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

function run<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const blobStore = {
  async put(key: string, blob: Blob): Promise<void> {
    const db = await open();
    if (db) {
      try {
        await run(db, 'readwrite', (s) => s.put(blob, key));
        return;
      } catch {
        /* 메모리로 */
      }
    }
    memory.set(key, blob);
  },
  async get(key: string): Promise<Blob | null> {
    if (memory.has(key)) return memory.get(key)!;
    const db = await open();
    if (!db) return null;
    try {
      return ((await run<Blob | undefined>(db, 'readonly', (s) => s.get(key))) ?? null) as Blob | null;
    } catch {
      return null;
    }
  },
  async delete(key: string): Promise<void> {
    memory.delete(key);
    const u = urls.get(key);
    if (u) URL.revokeObjectURL(u);
    urls.delete(key);
    const db = await open();
    if (!db) return;
    try {
      await run(db, 'readwrite', (s) => s.delete(key));
    } catch {
      /* 없으면 그만 */
    }
  },
  /** 화면에서 쓸 주소 (blob:). 같은 파일은 같은 주소 */
  async url(key: string | null): Promise<string | null> {
    if (!key) return null;
    if (urls.has(key)) return urls.get(key)!;
    const blob = await this.get(key);
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    urls.set(key, u);
    return u;
  },
};
