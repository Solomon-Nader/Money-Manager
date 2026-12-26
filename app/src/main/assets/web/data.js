'use strict';
/* Storage and sync. Every record lives on the device first; sync is optional and runs in the background. */
const Store = (() => {
  let db, ses = null, wallets = [], cb = {}, running = false, again = false, st = { net: 'local', err: '' }, timer, tick = 0;
  const P = r => new Promise((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
  const done = t => new Promise((y, n) => { t.oncomplete = () => y(); t.onerror = t.onabort = () => n(t.error); });
  const T = (s, m = 'readwrite') => db.transaction(s, m);
  async function init(callbacks) {
    cb = callbacks;
    const r = indexedDB.open('family-money', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('docs', { keyPath: ['w', 'id'] }).createIndex('w', 'w'); d.createObjectStore('kv'); d.createObjectStore('img', { keyPath: 'id' }).createIndex('w', 'w'); };
    db = await P(r);
    const k = T('kv', 'readonly').objectStore('kv'); [ses, wallets] = [await P(k.get('session')) || null, await P(k.get('wallets')) || []];
    try { navigator.storage?.persist?.(); } catch {}
    addEventListener('online', () => sync());
    timer = setInterval(() => { if (!document.hidden) { tick++; sync(tick % 5 === 0); } }, 12000);
    return { ses, wallets };
  }
  const kv = (k, v) => { const t = T('kv'); t.objectStore('kv').put(v, k); return done(t); };
  const saveW = () => kv('wallets', wallets);
  const load = w => P(T('docs', 'readonly').objectStore('docs').index('w').getAll(w));
  // list: [{id, d}] where d === null deletes. Returns the stored rows.
  async function put(w, list) {
    const t = T('docs'), s = t.objectStore('docs'), out = [], now = Date.now() + (ses?.skew || 0);
    for (const { id, d } of list) { const o = await P(s.get([w, id])); const row = { w, id, d, m: Math.max(now, (o?.m || 0) + 1), dirty: 1 }; s.put(row); out.push(row); }
    await done(t); if (ses) setTimeout(() => sync(), 50); return out;
  }
  const dirty = async w => (await load(w)).filter(r => r.dirty);
  const setNet = (net, err = '') => { st = { net, err }; cb.status?.(st); };

  async function call(a, body = {}, url) {
    const c = new AbortController(), k = setTimeout(() => c.abort(), 30000);
    let r, j;
    // text/plain keeps this a simple request: no CORS preflight and nothing for a host to strip.
    try { r = await fetch(url || ses.url, { method: 'POST', cache: 'no-store', credentials: 'omit', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...body, a, token: url ? undefined : ses?.token }), signal: c.signal }); j = await r.text(); }
    catch { throw { code: 'offline' }; } finally { clearTimeout(k); }
    try { j = JSON.parse(j); } catch { throw { code: 'not_server' }; }
    if (!j.ok) throw { code: j.error || 'server' };
    return j;
  }
  async function begin(url, r) { // after register, login or reset
    ses = { url, token: r.token, uid: r.user.id, email: r.user.email, name: r.user.name, skew: r.now - Date.now() }; await kv('session', ses); await merge(r.wallets); cb.session?.(ses); sync(true); return r;
  }
  async function merge(list) {
    for (const x of list) { const o = wallets.find(w => w.id === x.id); if (o) Object.assign(o, { remote: 1, role: x.role, n: x.n, off: 0 }); else wallets.push({ id: x.id, name: x.name, since: 0, remote: 1, role: x.role, n: x.n }); }
    await saveW(); cb.wallets?.(wallets);
  }
  async function one(w) {
    if (!w.remote && !(await load(w.id)).length) return; // still being set up
    if (!w.remote) { await call('wallet_create', { w: w.id, name: w.name || '' }); w.remote = 1; w.role = 'owner'; w.since = 0; await saveW(); }
    for (let i = 0; i < 2000; i++) {
      const all = await dirty(w.id), push = all.slice(0, 200), sent = new Map(push.map(r => [r.id, r.m]));
      const r = await call('sync', { w: w.id, since: w.since || 0, changes: push.map(x => ({ id: x.id, m: x.m, d: x.d === null ? null : JSON.stringify(x.d) })) });
      const t = T(['docs', 'kv']), s = t.objectStore('docs'), fresh = [];
      for (const [id, m] of sent) { const o = await P(s.get([w.id, id])); if (o && o.m === m) { o.dirty = 0; s.put(o); } }
      for (const c of r.changes) { const o = await P(s.get([w.id, c.id])); if (o?.dirty && o.m >= c.m) continue; const row = { w: w.id, id: c.id, d: c.d === null ? null : JSON.parse(c.d), m: c.m, dirty: 0 }; s.put(row); if (!o || o.m !== c.m || JSON.stringify(o.d) !== JSON.stringify(row.d)) fresh.push(row); }
      Object.assign(w, { since: r.rev, role: r.role, n: r.n, off: 0 }); ses.skew = r.now - Date.now();
      t.objectStore('kv').put(wallets, 'wallets'); // the cursor is saved in the same transaction as the records it covers
      await done(t); if (fresh.length) cb.rows?.(fresh);
      if (!r.more && all.length <= 200) break;
    }
    const up = (await P(T('img', 'readonly').objectStore('img').index('w').getAll(w.id))).filter(x => x.up);
    for (const x of up) { await call('img_put', { w: w.id, id: x.id, d: x.d }); const t = T('img'); t.objectStore('img').put({ ...x, up: 0 }); await done(t); }
  }
  async function sync(all) {
    if (!ses) return setNet('local'); if (running) { again = again || (all ? 2 : 1); return; }
    running = true; const cur = cb.current?.(); let e0 = null; if (st.net !== 'ok') setNet('sync');
    try {
      if (all) { const r = await call('me'); await merge(r.wallets); for (const w of wallets) if (w.remote && !r.wallets.some(x => x.id === w.id) && !w.off) { w.off = 1; await saveW(); cb.wallets?.(wallets); } }
      for (const w of wallets) { if (w.off || !(all || w.id === cur || !w.remote || (await dirty(w.id)).length)) continue;
        try { await one(w); } catch (e) { if (e?.code === 'no_access') { w.off = 1; await saveW(); cb.wallets?.(wallets); } else throw e; } }
    } catch (e) { e0 = e; if (!e?.code) console.error(e); }
    running = false; const c = e0?.code;
    setNet(!e0 ? 'ok' : c === 'offline' ? 'offline' : c === 'auth' ? 'auth' : 'err', c || ''); cb.synced?.(!e0);
    if (again) { const a = again === 2; again = false; sync(a); }
  }
  return {
    init, load, put, call, sync, dirty, saveW, get ses() { return ses; }, get wallets() { return wallets; }, get st() { return st; },
    async addWallet(name) { const w = { id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10), name, since: 0 }; wallets.push(w); await saveW(); return w; },
    async dropWallet(id) { wallets = wallets.filter(w => w.id !== id); const t = T(['docs', 'img', 'kv']); for (const n of ['docs', 'img']) { const c = t.objectStore(n).index('w').openCursor(IDBKeyRange.only(id)); c.onsuccess = () => { const x = c.result; if (x) { x.delete(); x.continue(); } }; } t.objectStore('kv').put(wallets, 'wallets'); await done(t); },
    register: (url, b) => call('register', b, url).then(r => begin(url, r)), login: (url, b) => call('login', b, url).then(r => begin(url, r)), reset: (url, b) => call('reset', b, url).then(r => begin(url, r)),
    async join(invite) { const r = await call('join', { invite }); await merge(r.wallets); sync(true); return r; },
    async signOut(local) { if (!local) try { await call('logout'); } catch {} ses = null; await kv('session', null); for (const w of [...wallets]) if (w.remote) await this.dropWallet(w.id); setNet('local'); },
    async wipe() { clearInterval(timer); db.close(); await new Promise(y => { const r = indexedDB.deleteDatabase('family-money'); r.onsuccess = r.onerror = r.onblocked = y; }); },
    async putImg(w, id, d) { const t = T('img'); t.objectStore('img').put({ id, w, d, up: 1 }); await done(t); if (ses) sync(); },
    async getImg(w, id) { const o = await P(T('img', 'readonly').objectStore('img').get(id)); if (o) return o.d; if (!ses) throw { code: 'missing' }; const r = await call('img_get', { w, id }); const t = T('img'); t.objectStore('img').put({ id, w, d: r.d, up: 0 }); await done(t); return r.d; }
  };
})();
