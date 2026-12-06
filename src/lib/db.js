const DB_NAME = 'raf_inventory_local_db_v1'
const DB_VERSION = 1
const STORE_NAME = 'records'
const LS_FALLBACK_PREFIX = 'raf_ls_v1_'

const _memoryCache = new Map()
const _listeners = new Map() // key -> Set<callback>
let _dbPromise = null

function _nowIso() {
  return new Date().toISOString()
}

function _genId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

function _channelKey(scope, collection) {
  return `${scope}:${collection}`
}

function _emit(scope, collection, event) {
  const key = _channelKey(scope, collection)
  const set = _listeners.get(key)
  if (!set || set.size === 0) return
  for (const cb of Array.from(set)) {
    try {
      cb(event)
    } catch {
      // تجاهل أخطاء المستمعين حتى لا تتعطل بقية التحديثات
    }
  }
}

function _lsRead(key) {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(LS_FALLBACK_PREFIX + key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function _lsWrite(key, value) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(LS_FALLBACK_PREFIX + key, JSON.stringify(value))
  } catch {
    // في حال امتلاء localStorage يظل IndexedDB والذاكرة نشطين
  }
}

function _openIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (_dbPromise) return _dbPromise

  _dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })

  return _dbPromise
}

async function _idbGet(storageKey) {
  const idb = await _openIdb()
  if (!idb) return null
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(storageKey)
      req.onsuccess = () => resolve(req.result ? req.result.rows : null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function _idbPut(storageKey, rows) {
  const idb = await _openIdb()
  if (!idb) return
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      store.put({ storageKey, rows, updatedAt: _nowIso() })
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function _loadCollection(scope, collection) {
  const key = _channelKey(scope, collection)
  if (_memoryCache.has(key)) {
    return _memoryCache.get(key)
  }

  let rows = await _idbGet(key)
  if (!Array.isArray(rows)) {
    const lsRows = _lsRead(key)
    rows = Array.isArray(lsRows) ? lsRows : []
    if (rows.length > 0) {
      await _idbPut(key, rows)
    }
  } else {
    _lsWrite(key, rows)
  }

  _memoryCache.set(key, rows)
  return rows
}

async function _saveCollection(scope, collection, rows) {
  const key = _channelKey(scope, collection)
  const clean = Array.isArray(rows) ? rows : []
  _memoryCache.set(key, clean)
  _lsWrite(key, clean)
  await _idbPut(key, clean)
}

function _matchFilters(row, filters) {
  if (!filters || typeof filters !== 'object') return true
  for (const [k, expected] of Object.entries(filters)) {
    if (expected === undefined) continue
    const actual = row ? row[k] : undefined
    if (expected === null) {
      if (actual !== null && actual !== undefined) return false
      continue
    }
    if (Array.isArray(expected)) {
      if (!expected.includes(actual)) return false
      continue
    }
    if (typeof expected === 'object' && expected !== null) {
      if ('$eq' in expected && actual !== expected.$eq) return false
      if ('$ne' in expected && actual === expected.$ne) return false
      if ('$in' in expected && Array.isArray(expected.$in) && !expected.$in.includes(actual)) return false
      if ('$gte' in expected && !(actual >= expected.$gte)) return false
      if ('$lte' in expected && !(actual <= expected.$lte)) return false
      if ('$gt' in expected && !(actual > expected.$gt)) return false
      if ('$lt' in expected && !(actual < expected.$lt)) return false
      if ('gte' in expected && !(actual >= expected.gte)) return false
      if ('lte' in expected && !(actual <= expected.lte)) return false
      if ('gt' in expected && !(actual > expected.gt)) return false
      if ('lt' in expected && !(actual < expected.lt)) return false
      continue
    }
    if (actual !== expected) return false
  }
  return true
}

function _sortRows(rows, order) {
  if (!order) return rows.slice()
  const list = Array.isArray(order) ? order : String(order).split(',').map((s) => s.trim()).filter(Boolean)
  if (list.length === 0) return rows.slice()

  return rows.slice().sort((a, b) => {
    for (const spec of list) {
      const desc = spec.startsWith('-')
      const field = desc ? spec.slice(1) : spec
      const va = a?.[field]
      const vb = b?.[field]
      if (va === vb) continue
      if (va === undefined || va === null) return desc ? -1 : 1
      if (vb === undefined || vb === null) return desc ? 1 : -1
      if (typeof va === 'number' && typeof vb === 'number') {
        return desc ? vb - va : va - vb
      }
      const cmp = String(va).localeCompare(String(vb), undefined, { numeric: true })
      if (cmp !== 0) return desc ? -cmp : cmp
    }
    return 0
  })
}

function _applyQuery(rows, filters, options = {}) {
  const opts = options || {}
  let res = rows.filter((r) => _matchFilters(r, filters))
  if (opts.order) {
    res = _sortRows(res, opts.order)
  }
  if (typeof opts.offset === 'number' && opts.offset > 0) {
    res = res.slice(opts.offset)
  }
  if (typeof opts.limit === 'number' && opts.limit > 0) {
    res = res.slice(0, opts.limit)
  }
  return res
}

function _subscribe(scope, collection, callback) {
  const key = _channelKey(scope, collection)
  if (!_listeners.has(key)) _listeners.set(key, new Set())
  const set = _listeners.get(key)
  set.add(callback)
  return {
    unsubscribe() {
      set.delete(callback)
    },
  }
}

async function _select(scope, collection, filters = {}, options = {}) {
  const rows = await _loadCollection(scope, collection)
  return _applyQuery(rows, filters, options).map((r) => ({ ...r }))
}

async function _get(scope, collection, id) {
  if (!id) return null
  const rows = await _loadCollection(scope, collection)
  const found = rows.find((r) => r && r.id === id)
  return found ? { ...found } : null
}

async function _insert(scope, collection, data) {
  const rows = await _loadCollection(scope, collection)
  const now = _nowIso()
  const record = {
    ...(data && typeof data === 'object' ? data : {}),
    id: (data && data.id) ? data.id : _genId(),
    createdAt: (data && data.createdAt) ? data.createdAt : now,
    updatedAt: now,
  }
  const next = rows.concat(record)
  await _saveCollection(scope, collection, next)
  _emit(scope, collection, { type: 'INSERT', row: { ...record }, id: record.id })
  return { ...record }
}

async function _insertMany(scope, collection, items = [], options = {}) {
  if (!Array.isArray(items) || items.length === 0) return []
  const rows = await _loadCollection(scope, collection)
  const now = _nowIso()
  const idField = options?.idField
  const next = rows.slice()
  const inserted = []

  for (const raw of items) {
    const data = raw && typeof raw === 'object' ? raw : {}
    const customId = idField && data[idField] ? String(data[idField]) : data.id
    const id = customId || _genId()
    const existingIdx = next.findIndex((r) => r && r.id === id)

    if (existingIdx !== -1) {
      const updated = {
        ...next[existingIdx],
        ...data,
        id,
        createdAt: next[existingIdx].createdAt || now,
        updatedAt: now,
      }
      next[existingIdx] = updated
      inserted.push({ ...updated })
    } else {
      const record = {
        ...data,
        id,
        createdAt: data.createdAt || now,
        updatedAt: now,
      }
      next.push(record)
      inserted.push({ ...record })
    }
  }

  await _saveCollection(scope, collection, next)
  _emit(scope, collection, { type: 'SYNC', rows: next })
  return inserted
}

async function _update(scope, collection, id, patch) {
  if (!id) throw new Error('Missing record id for update')
  const rows = await _loadCollection(scope, collection)
  const idx = rows.findIndex((r) => r && r.id === id)
  if (idx === -1) {
    throw new Error(`Record not found in ${collection}: ${id}`)
  }
  const updated = {
    ...rows[idx],
    ...(patch && typeof patch === 'object' ? patch : {}),
    id: rows[idx].id,
    createdAt: rows[idx].createdAt || _nowIso(),
    updatedAt: _nowIso(),
  }
  const next = rows.slice()
  next[idx] = updated
  await _saveCollection(scope, collection, next)
  _emit(scope, collection, { type: 'UPDATE', row: { ...updated }, id: updated.id })
  return { ...updated }
}

async function _increment(scope, collection, id, field, delta = 1) {
  if (!id) throw new Error('Missing record id for increment')
  const rows = await _loadCollection(scope, collection)
  const idx = rows.findIndex((r) => r && r.id === id)
  if (idx === -1) {
    throw new Error(`Record not found in ${collection}: ${id}`)
  }
  const current = Number(rows[idx]?.[field]) || 0
  const nextVal = current + (Number(delta) || 0)
  return _update(scope, collection, id, { [field]: nextVal })
}

async function _upsert(scope, collection, data, explicitId) {
  const targetId = explicitId || data?.id
  if (targetId) {
    const existing = await _get(scope, collection, targetId)
    if (existing) {
      return _update(scope, collection, targetId, { ...data, id: targetId })
    }
    return _insert(scope, collection, { ...data, id: targetId })
  }
  return _insert(scope, collection, data)
}

async function _delete(scope, collection, id) {
  if (!id) return false
  const rows = await _loadCollection(scope, collection)
  const next = rows.filter((r) => r && r.id !== id)
  await _saveCollection(scope, collection, next)
  _emit(scope, collection, { type: 'DELETE', id })
  return true
}

export const db = {
  // القراءة الخاصة بالمستخدم (محلياً على الجهاز)
  select: (collection, filters = {}, options = {}) => _select('local', collection, filters, options),
  selectAll: (collection, filters = {}, options = {}) => _select('local', collection, filters, { ...options, limit: undefined }),
  get: (collection, id) => _get('local', collection, id),

  // الكتابة والتعديل والحذف
  insert: (collection, data) => _insert('local', collection, data),
  insertMany: (collection, items, options) => _insertMany('local', collection, items, options),
  update: (collection, id, patch) => _update('local', collection, id, patch),
  increment: (collection, id, field, delta = 1) => _increment('local', collection, id, field, delta),
  upsert: (collection, data, explicitId) => _upsert('local', collection, data, explicitId),
  delete: (collection, id) => _delete('local', collection, id),

  // الإحصاءات والتجميع
  async count(collection, filters = {}) {
    const rows = await _select('local', collection, filters)
    return rows.length
  },
  async sum(collection, field, filters = {}) {
    const rows = await _select('local', collection, filters)
    return rows.reduce((acc, r) => acc + (Number(r?.[field]) || 0), 0)
  },
  async avg(collection, field, filters = {}) {
    const rows = await _select('local', collection, filters)
    if (rows.length === 0) return 0
    const total = rows.reduce((acc, r) => acc + (Number(r?.[field]) || 0), 0)
    return total / rows.length
  },
  async search(collection, queryText, fields = [], filters = {}) {
    const q = String(queryText || '').trim().toLowerCase()
    const rows = await _select('local', collection, filters)
    if (!q) return rows
    return rows.filter((r) => {
      const targetFields = fields.length > 0 ? fields : Object.keys(r || {})
      return targetFields.some((f) => String(r?.[f] ?? '').toLowerCase().includes(q))
    })
  },
  async groupBy(collection, groupField, options = {}) {
    const rows = await _select('local', collection, options.filters || {})
    const map = new Map()
    const agg = options.agg || 'count'
    const field = options.field
    for (const r of rows) {
      const k = r?.[groupField] ?? 'غير محدد'
      if (!map.has(k)) map.set(k, { key: k, count: 0, sum: 0 })
      const entry = map.get(k)
      entry.count += 1
      entry.sum += Number(r?.[field]) || 0
    }
    return Array.from(map.values()).map((entry) => ({
      [groupField]: entry.key,
      key: entry.key,
      count: entry.count,
      sum: entry.sum,
      value: agg === 'sum' ? entry.sum : entry.count,
    }))
  },

  // الدوال المشتركة (موجهة لنفس التخزين المحلي الآمن لضمان عمل كل الصفحات دون شبكة)
  selectShared: (collection, filters = {}, options = {}) => _select('local', collection, filters, options),
  selectAllShared: (collection, filters = {}, options = {}) => _select('local', collection, filters, { ...options, limit: undefined }),
  getShared: (collection, id) => _get('local', collection, id),
  insertShared: (collection, data) => _insert('local', collection, data),
  insertManyShared: (collection, items, options) => _insertMany('local', collection, items, options),
  updateShared: (collection, id, patch) => _update('local', collection, id, patch),
  incrementShared: (collection, id, field, delta = 1) => _increment('local', collection, id, field, delta),
  upsertShared: (collection, data, explicitId) => _upsert('local', collection, data, explicitId),
  deleteShared: (collection, id) => _delete('local', collection, id),
  countShared: (collection, filters = {}) => db.count(collection, filters),
  sumShared: (collection, field, filters = {}) => db.sum(collection, field, filters),
  avgShared: (collection, field, filters = {}) => db.avg(collection, field, filters),
  searchShared: (collection, queryText, fields = [], filters = {}) => db.search(collection, queryText, fields, filters),
  groupByShared: (collection, groupField, options = {}) => db.groupBy(collection, groupField, options),

  // الاشتراكات الفورية المحلية
  subscribe: (collection, callback) => _subscribe('local', collection, callback),
  subscribeShared: (collection, callback) => _subscribe('local', collection, callback),

  // أدوات مساعدة للنسخ الاحتياطي والاستعادة اليدوية
  async exportAllBackup() {
    const collections = ['products', 'movements', 'maintenance', 'maintenance_items', 'invoices', 'reports', 'settings']
    const payload = { version: 1, exportedAt: _nowIso(), collections: {} }
    for (const col of collections) {
      payload.collections[col] = await _loadCollection('local', col)
    }
    return payload
  },

  async importAllBackup(backupData) {
    if (!backupData || typeof backupData !== 'object' || !backupData.collections) {
      throw new Error('ملف النسخة الاحتياطية غير صالح')
    }
    for (const [col, rows] of Object.entries(backupData.collections)) {
      if (Array.isArray(rows)) {
        await _saveCollection('local', col, rows)
        _emit('local', col, { type: 'SYNC', rows })
      }
    }
    return true
  },

  async restoreBackup(backupData) {
    if (!backupData || typeof backupData !== 'object') {
      throw new Error('ملف النسخة الاحتياطية غير صالح')
    }
    const sourceCollections =
      backupData.collections && typeof backupData.collections === 'object' && !Array.isArray(backupData.collections)
        ? backupData.collections
        : backupData

    if (!sourceCollections || typeof sourceCollections !== 'object' || Array.isArray(sourceCollections)) {
      throw new Error('بنية بيانات النسخة الاحتياطية غير صحيحة')
    }

    for (const [col, rows] of Object.entries(sourceCollections)) {
      if (Array.isArray(rows)) {
        await _saveCollection('local', col, rows)
        _emit('local', col, { type: 'SYNC', rows })
      }
    }
    return true
  },
}

export default db
