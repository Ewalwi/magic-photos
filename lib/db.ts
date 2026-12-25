import type { Advice } from './schema';
import type { Edits } from './edit';

export interface Photo { id: string; createdAt: number; original: Blob; edited?: Blob; edits?: Edits; advice?: Advice; subject?: string }

function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('magic-photos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('photos', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('photos', mode);
      const req = work(tx.objectStore('photos'));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export const savePhoto = (p: Photo) => run('readwrite', (s) => s.put(p));
export const deletePhoto = (id: string) => run('readwrite', (s) => s.delete(id));
export const listPhotos = async () => ((await run('readonly', (s) => s.getAll())) as Photo[]).sort((a, b) => b.createdAt - a.createdAt);
