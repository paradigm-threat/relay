/**
 * clevos Finder local index (Pass B skeleton).
 * Profile C: IndexedDB store (SQLite-shaped schema) over demo / virtual places.
 * Host FS crawl + inotify land in Pass E via clevosHost.fs.
 *
 * Schema sketch (FINDER_SEARCH.md):
 *   files(path, name, mime, size, mtime, rootId, kind, git?, ipfs?, cid?)
 *   roots(id, path, kind)
 *   meta(key, value)
 *
 * Query: prefix / substring on name + path; optional MIME filter.
 * Open hits via Pass A clevosAssoc — do not duplicate open logic.
 */
;(function (global) {
  var DB_NAME = 'clevos-finder-index'
  var DB_VERSION = 1
  var STORE_FILES = 'files'
  var STORE_ROOTS = 'roots'
  var STORE_META = 'meta'
  var SCHEMA_VERSION = 1

  var mem = {
    files: [],
    roots: {},
    meta: { schema: SCHEMA_VERSION },
  }
  var dbPromise = null
  var queryGen = 0
  var ready = false

  function openDb() {
    if (dbPromise) return dbPromise
    if (!global.indexedDB) {
      dbPromise = Promise.resolve(null)
      return dbPromise
    }
    dbPromise = new Promise(function (resolve) {
      try {
        var req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = function () {
          var db = req.result
          if (!db.objectStoreNames.contains(STORE_FILES)) {
            var files = db.createObjectStore(STORE_FILES, { keyPath: 'path' })
            files.createIndex('name', 'name', { unique: false })
            files.createIndex('rootId', 'rootId', { unique: false })
            files.createIndex('mime', 'mime', { unique: false })
          }
          if (!db.objectStoreNames.contains(STORE_ROOTS)) {
            db.createObjectStore(STORE_ROOTS, { keyPath: 'id' })
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' })
          }
        }
        req.onsuccess = function () {
          resolve(req.result)
        }
        req.onerror = function () {
          resolve(null)
        }
      } catch (e) {
        resolve(null)
      }
    })
    return dbPromise
  }

  function idbReq(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () {
        resolve(req.result)
      }
      req.onerror = function () {
        reject(req.error || new Error('idb'))
      }
    })
  }

  function withStore(store, mode, fn) {
    return openDb().then(function (db) {
      if (!db) return fn(null)
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode)
        var s = tx.objectStore(store)
        Promise.resolve(fn(s))
          .then(function (v) {
            tx.oncomplete = function () {
              resolve(v)
            }
            tx.onerror = function () {
              reject(tx.error)
            }
          })
          .catch(reject)
      })
    })
  }

  function normalizeRow(rootId, rootPath, row) {
    var name = row.name || ''
    var path = row.path || (rootPath.replace(/\/$/, '') + '/' + name)
    return {
      path: path,
      name: name,
      mime: row.mime || '',
      size: typeof row.size === 'number' ? row.size : 0,
      mtime: row.mtime || 0,
      inode: row.inode || '',
      cid: row.cid || '',
      git: row.git || '',
      ipfs: !!row.ipfs,
      kind: row.kind === 'dir' || row.kind === 'folder' ? 'dir' : 'file',
      rootId: rootId,
    }
  }

  function hydrateMemFromIdb(db) {
    if (!db) return Promise.resolve()
    return withStore(STORE_FILES, 'readonly', function (s) {
      if (!s) return []
      return idbReq(s.getAll())
    }).then(function (all) {
      if (Array.isArray(all) && all.length && !mem.files.length) {
        mem.files = all
      }
    })
  }

  function ensure() {
    return openDb()
      .then(function (db) {
        if (!db) {
          ready = true
          return { backend: 'memory', schema: SCHEMA_VERSION }
        }
        return withStore(STORE_META, 'readwrite', function (s) {
          if (!s) return
          s.put({ key: 'schema', value: SCHEMA_VERSION })
          s.put({ key: 'updated_at', value: Date.now() })
        })
          .then(function () {
            return hydrateMemFromIdb(db)
          })
          .then(function () {
            ready = true
            return { backend: 'idb', schema: SCHEMA_VERSION }
          })
      })
      .catch(function () {
        ready = true
        return { backend: 'memory', schema: SCHEMA_VERSION }
      })
  }

  function upsertRoot(root) {
    if (!root || !root.id) return Promise.resolve()
    var rec = {
      id: root.id,
      path: root.path || '',
      kind: root.kind || 'place',
    }
    mem.roots[rec.id] = rec
    return withStore(STORE_ROOTS, 'readwrite', function (s) {
      if (s) s.put(rec)
    })
  }

  function clearRoot(rootId) {
    mem.files = mem.files.filter(function (f) {
      return f.rootId !== rootId
    })
    return openDb().then(function (db) {
      if (!db) return
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE_FILES, 'readwrite')
        var s = tx.objectStore(STORE_FILES)
        var idx = s.index('rootId')
        var req = idx.openCursor(IDBKeyRange.only(rootId))
        req.onsuccess = function () {
          var cursor = req.result
          if (cursor) {
            cursor.delete()
            cursor.continue()
          }
        }
        tx.oncomplete = function () {
          resolve()
        }
        tx.onerror = function () {
          reject(tx.error)
        }
      })
    })
  }

  function putFiles(files) {
    if (!files || !files.length) return Promise.resolve()
    for (var i = 0; i < files.length; i++) {
      var f = files[i]
      var found = -1
      for (var j = 0; j < mem.files.length; j++) {
        if (mem.files[j].path === f.path) {
          found = j
          break
        }
      }
      if (found >= 0) mem.files[found] = f
      else mem.files.push(f)
    }
    return withStore(STORE_FILES, 'readwrite', function (s) {
      if (!s) return
      for (var k = 0; k < files.length; k++) s.put(files[k])
    })
  }

  /**
   * Replace all indexed rows for a place/root from Finder demo (or host) rows.
   */
  function indexPlace(rootId, rootPath, rows) {
    var files = (rows || []).map(function (r) {
      return normalizeRow(rootId, rootPath, r)
    })
    return upsertRoot({ id: rootId, path: rootPath, kind: 'place' })
      .then(function () {
        return clearRoot(rootId)
      })
      .then(function () {
        return putFiles(files)
      })
      .then(function () {
        return { rootId: rootId, count: files.length }
      })
  }

  function matchQuery(file, qLower, mimeFilter) {
    if (mimeFilter && file.mime && file.mime !== mimeFilter) return false
    if (!qLower) return true
    var name = (file.name || '').toLowerCase()
    var path = (file.path || '').toLowerCase()
    if (name.indexOf(qLower) !== -1) return true
    if (path.indexOf(qLower) !== -1) return true
    // Prefix tokens (space-separated)
    var parts = qLower.split(/\s+/).filter(Boolean)
    if (parts.length > 1) {
      return parts.every(function (p) {
        return name.indexOf(p) !== -1 || path.indexOf(p) !== -1
      })
    }
    return false
  }

  function scoreHit(file, qLower) {
    var name = (file.name || '').toLowerCase()
    if (!qLower) return 0
    if (name === qLower) return 100
    if (name.indexOf(qLower) === 0) return 80
    if (name.indexOf(qLower) !== -1) return 60
    if ((file.path || '').toLowerCase().indexOf(qLower) !== -1) return 40
    return 10
  }

  /**
   * @param {{ q: string, mime?: string, rootId?: string, limit?: number }} opts
   * @returns {Promise<{ gen: number, hits: object[], backend: string }>}
   */
  function query(opts) {
    opts = opts || {}
    var gen = ++queryGen
    var q = String(opts.q || '').trim()
    var qLower = q.toLowerCase()
    var mimeFilter = opts.mime || ''
    var rootId = opts.rootId || ''
    var limit = typeof opts.limit === 'number' ? opts.limit : 200

    function fromMem() {
      var hits = []
      for (var i = 0; i < mem.files.length; i++) {
        var f = mem.files[i]
        if (rootId && f.rootId !== rootId) continue
        if (!matchQuery(f, qLower, mimeFilter)) continue
        hits.push(f)
      }
      hits.sort(function (a, b) {
        return scoreHit(b, qLower) - scoreHit(a, qLower)
      })
      return hits.slice(0, limit)
    }

    // Prefer in-memory mirror (kept in sync by indexPlace) for lean keystroke queries
    return openDb()
      .then(function (db) {
        if (mem.files.length || !db) {
          return {
            gen: gen,
            hits: fromMem(),
            backend: db ? 'idb+mem' : 'memory',
          }
        }
        return hydrateMemFromIdb(db).then(function () {
          return { gen: gen, hits: fromMem(), backend: 'idb' }
        })
      })
      .then(function (result) {
        if (gen !== queryGen) {
          result.stale = true
        }
        return result
      })
  }

  function hitsToRows(hits) {
    return (hits || []).map(function (f) {
      return {
        name: f.name,
        kind: f.kind,
        mime: f.mime,
        path: f.path,
        git: f.git,
        ipfs: f.ipfs,
        subtitle: f.path,
        rootId: f.rootId,
      }
    })
  }

  function stats() {
    return {
      ready: ready,
      fileCount: mem.files.length,
      rootCount: Object.keys(mem.roots).length,
      schema: SCHEMA_VERSION,
    }
  }

  function cancelPending() {
    queryGen++
  }

  global.clevosFinderIndex = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    ensure: ensure,
    upsertRoot: upsertRoot,
    clearRoot: clearRoot,
    putFiles: putFiles,
    indexPlace: indexPlace,
    query: query,
    hitsToRows: hitsToRows,
    stats: stats,
    cancelPending: cancelPending,
  }
})(typeof window !== 'undefined' ? window : globalThis)
