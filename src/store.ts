import { empty, type Data } from "./policy.ts";
let db: IDBDatabase | undefined;
export async function load(): Promise<Data> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("neurochess-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("rival");
    open.onerror = open.onblocked = () => reject(Error("Storage unavailable"));
    open.onsuccess = () => {
      db = open.result;
      const req = db.transaction("rival").objectStore("rival").get("data");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result ?? empty());
    };
  });
}
export async function save(data: Data) {
  return new Promise<void>((resolve, reject) => {
    if (!db) return reject(Error("Storage unavailable"));
    const tx = db.transaction("rival", "readwrite");
    tx.objectStore("rival").put(data, "data");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
