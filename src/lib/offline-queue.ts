export interface QueuedCheckIn {
  slug: string;
  phoneOrPin: string;
  clientEventId: string;
  queuedAt: string;
}

const DB_NAME = "vyayamos_offline_db";
const DB_VERSION = 1;
const STORE_NAME = "pending_checkins";

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "clientEventId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getQueuedCheckIns(): Promise<QueuedCheckIn[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as QueuedCheckIn[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function enqueueOfflineCheckIn(
  item: QueuedCheckIn
): Promise<QueuedCheckIn[]> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore when SSR/unavailable
  }
  return getQueuedCheckIns();
}

async function removeQueuedCheckIn(clientEventId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(clientEventId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
}

export async function flushOfflineCheckIns(): Promise<{
  synced: number;
  remaining: number;
}> {
  const queue = await getQueuedCheckIns();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;

  for (const item of queue) {
    try {
      const res = await fetch(`/api/gyms/${item.slug}/checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneOrPin: item.phoneOrPin,
          clientEventId: item.clientEventId,
          source: "OFFLINE_SYNC",
        }),
      });
      if (res.ok || res.status === 404) {
        await removeQueuedCheckIn(item.clientEventId);
        synced += 1;
      }
    } catch {
      // Keep in IndexedDB until connectivity stabilizes
    }
  }

  const remainingList = await getQueuedCheckIns();
  return { synced, remaining: remainingList.length };
}
