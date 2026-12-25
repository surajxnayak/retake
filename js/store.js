/*
 * What Retake remembers, all of it in this browser: scripts and settings in localStorage, takes in IndexedDB.
 * Both can be missing or full, for example in a private window, so callers must cope with a failure.
 */
globalThis.Retake ??= {};
(() => {
  'use strict';

  const KEY = 'retake';

  const saved = {
    load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } },
    save(data) { try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; } }
  };

  let opening;
  const open = () => opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('takes', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  async function run(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('takes', mode), request = work(transaction.objectStore('takes'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }
  const takeStore = {
    all: () => run('readonly', store => store.getAll()),
    put: take => run('readwrite', store => store.put(take)),
    remove: id => run('readwrite', store => store.delete(id))
  };

  Object.assign(globalThis.Retake, { saved, takeStore });
})();
