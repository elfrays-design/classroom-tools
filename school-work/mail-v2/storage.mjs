export function connectDatabase(demo) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(demo ? 'school-mail-demo-v2' : 'school-mail-local-v2', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('institutions');
      request.result.createObjectStore('vectors');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function read(db, store, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function write(db, store, key, value, expectedRevision) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const target = tx.objectStore(store);
    let conflict = false;
    tx.oncomplete = resolve;
    tx.onabort = () => reject(conflict ? Error('다른 탭에서 변경된 자료입니다. 새로고침 후 다시 시도하세요.') : tx.error);
    if (expectedRevision === undefined) {
      target.put(value, key);
      return;
    }
    const current = target.get(key);
    current.onsuccess = () => {
      if ((current.result?.revision || 0) !== expectedRevision) {
        conflict = true;
        tx.abort();
        return;
      }
      target.put(value, key);
    };
  });
}
