/* store.js — durable local storage. IndexedDB with a localStorage fallback,
   so the app keeps working in private windows and older browsers. */
(function (root) {
  'use strict';

  var DB_NAME = 'aligner-tracker';
  var DB_VERSION = 1;
  var STORE = 'kv';
  var LS_PREFIX = 'aligner:';

  var dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!root.indexedDB) return reject(new Error('no indexeddb'));
      var req = root.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('indexeddb failed')); };
      req.onblocked = function () { reject(new Error('indexeddb blocked')); };
    }).catch(function (err) {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  }

  function idbGet(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function idbSet(key, value) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(value, key);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('aborted')); };
      });
    });
  }

  function lsGet(key) {
    try {
      var raw = root.localStorage.getItem(LS_PREFIX + key);
      return raw === null ? undefined : JSON.parse(raw);
    } catch (e) { return undefined; }
  }

  function lsSet(key, value) {
    try {
      root.localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
      return true;
    } catch (e) { return false; }
  }

  function get(key) {
    return idbGet(key).catch(function () { return lsGet(key); });
  }

  function set(key, value) {
    /* Mirror to localStorage so a failed IndexedDB write never loses a tap. */
    return idbSet(key, value).catch(function () {
      var ok = lsSet(key, value);
      if (!ok) throw new Error('could not save');
      return true;
    });
  }

  root.Store = { get: get, set: set, KEYS: ['settings', 'trays', 'sessions', 'overrides', 'notes'] };
})(typeof self !== 'undefined' ? self : this);
