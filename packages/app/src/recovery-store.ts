import type { OpenChartDocument } from '@openchart/ir';

const STORE = 'documents';

export interface RecoveryRecord {
  readonly id: string;
  readonly savedAt: number;
  readonly document: OpenChartDocument;
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = window.indexedDB.open('openchart-recovery', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Recovery storage could not be opened'));
  }).catch((error: unknown) => {
    database = undefined;
    throw error;
  });
  return database;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const transaction = (await openDatabase()).transaction(STORE, mode);
  const request = action(transaction.objectStore(STORE));
  return new Promise<T>((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Recovery storage is unavailable'));
  });
}

function lockName(id: string): string {
  return `openchart-recovery:${id}`;
}

export function recoveryAvailable(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window && 'locks' in window.navigator;
}

export async function saveRecovery(id: string, document: OpenChartDocument): Promise<void> {
  await run('readwrite', (store) => store.put({ id, savedAt: Date.now(), document } satisfies RecoveryRecord));
}

export async function deleteRecovery(id: string): Promise<void> {
  await run('readwrite', (store) => store.delete(id));
}

/** Marks a document as open. The browser drops the lock when the window closes or crashes. */
export function holdRecovery(id: string): () => void {
  const controller = new AbortController();
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  void window.navigator.locks.request(lockName(id), { signal: controller.signal }, () => held)
    .catch(() => undefined);
  return () => {
    controller.abort();
    release();
  };
}

/** Unsaved documents whose window is gone, newest first. */
export async function listRecoveries(): Promise<readonly RecoveryRecord[]> {
  const records = await run<RecoveryRecord[]>('readonly', (store) => store.getAll() as IDBRequest<RecoveryRecord[]>);
  const open = new Set((await window.navigator.locks.query()).held?.map((lock) => lock.name));
  return records
    .filter((record) => !open.has(lockName(record.id)))
    .toSorted((left, right) => right.savedAt - left.savedAt);
}
