/*
 * Lentyna – katalogo su viršeliais eksportas (kai „Microsoft Graph“ prieiga negalima).
 *
 * 1. Kompiuterio naršyklėje atverkite bendrinamą „OneDrive“ aplanką.
 * 2. Kūrėjo įrankiuose (F12) → „Console“ įklijuokite visą šį tekstą ir spauskite „Enter“.
 *    Skirtuko neuždarykite: keliems tūkstančiams knygų reikia maždaug 20 minučių.
 * 3. Atsisiųstą „lentyna-virseliai.zip“ importuokite: Lentyna → Nustatymai → Importuoti katalogą.
 *
 * Scenarijus tik SKAITO: iš kiekvieno EPUB paimamas tik aprašas ir viršelis (HTTP Range).
 * Tarpiniai rezultatai laikomi šioje naršyklėje, todėl nutrūkus galima tęsti, o vėliau
 * apdorojamos tik naujos knygos. Duomenys trečiosioms šalims nesiunčiami.
 */
(async () => {
  const S = (window.__lentyna = { state: 'list', total: 0, done: 0, covers: 0, errors: 0, reused: 0 });
  try {
    const root = window.__lentynaRoot || new URLSearchParams(location.search).get('id') || prompt('Aplanko kelias, pvz. /personal/vardas/Documents/epub');
    if (!root) return;
    const web = (root.match(/^\/(?:personal|sites|teams)\/[^/]+/) || [''])[0];
    const api = `${location.origin}${web}/_api/web`;
    const opt = { headers: { accept: 'application/json;odata=nometadata' }, credentials: 'include' };
    const lit = (s) => encodeURIComponent(s.replace(/'/g, "''"));
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const get = async (url, o) => {
      for (let n = 0; ; n++) {
        let r;
        try {
          r = await fetch(url, o);
        } catch (e) {
          if (n >= 4) throw e;
          await sleep(2000 * (n + 1));
          continue;
        }
        if (r.ok) return r;
        if (n < 6 && [429, 500, 502, 503, 504].includes(r.status)) await sleep(1000 * (Number(r.headers.get('retry-after')) || 2 ** (n + 1)));
        else throw new Error(`HTTP ${r.status}`);
      }
    };

    // ---- file list -------------------------------------------------------------------
    const PAGE = 1000;
    const all = async (url) => {
      const out = [];
      for (let skip = 0; ; skip += PAGE) {
        const page = (await (await get(`${url}&$orderby=Name&$top=${PAGE}&$skip=${skip}`, opt)).json()).value || [];
        out.push(...page);
        if (page.length < PAGE) return out;
      }
    };
    const books = [];
    const walk = async (path) => {
      const base = `${api}/GetFolderByServerRelativePath(decodedurl='${lit(path)}')`;
      for (const f of await all(`${base}/Files?$select=Name,ServerRelativeUrl,Length,TimeCreated,TimeLastModified,UniqueId`)) {
        if (!/\.epub$/i.test(f.Name)) continue;
        books.push({
          id: f.UniqueId,
          name: f.Name,
          path: path.slice(root.length).replace(/^\//, ''),
          url: location.origin + f.ServerRelativeUrl.split('/').map(encodeURIComponent).join('/'),
          size: Number(f.Length) || 0,
          created: f.TimeCreated,
          modified: f.TimeLastModified,
        });
      }
      for (const d of await all(`${base}/Folders?$select=Name,ServerRelativeUrl`)) if (d.Name !== 'Forms') await walk(d.ServerRelativeUrl);
    };
    await walk(root);
    S.total = books.length;
    S.state = 'covers';

    // ---- resumable cache -------------------------------------------------------------
    const wrap = (rq) => new Promise((res, rej) => ((rq.onsuccess = () => res(rq.result)), (rq.onerror = () => rej(rq.error))));
    const open = indexedDB.open('lentyna-export', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('b');
    const idb = await wrap(open);
    const load = (k) => wrap(idb.transaction('b').objectStore('b').get(k));
    const save = (k, v) => wrap(idb.transaction('b', 'readwrite').objectStore('b').put(v, k));

    // ---- EPUB reading ----------------------------------------------------------------
    const u8 = async (x) => new Uint8Array(await x.arrayBuffer());
    const view = (b) => new DataView(b.buffer, b.byteOffset, b.length);
    const openZip = async (b) => {
      let full = null;
      const read = async (s, len) => {
        if (full) return full.subarray(s, s + len);
        const r = await get(b.url, { credentials: 'include', headers: { Range: `bytes=${s}-${Math.min(b.size, s + len) - 1}` } });
        const d = await u8(r);
        if (r.status === 206) return d;
        full = d;
        return full.subarray(s, s + len);
      };
      const ts = Math.max(0, b.size - 65558);
      const tail = await read(ts, b.size - ts);
      const tv = view(tail);
      let e = tail.length - 22;
      while (e >= 0 && tv.getUint32(e, true) !== 0x06054b50) e--;
      if (e < 0) throw new Error('ne ZIP');
      const cs = tv.getUint32(e + 12, true);
      const co = tv.getUint32(e + 16, true);
      const cd = co >= ts ? tail.subarray(co - ts, co - ts + cs) : await read(co, cs);
      const cv = view(cd);
      const files = new Map();
      for (let p = 0; p + 46 <= cd.length && cv.getUint32(p, true) === 0x02014b50; ) {
        const n = cv.getUint16(p + 28, true);
        const name = new TextDecoder().decode(cd.subarray(p + 46, p + 46 + n));
        files.set(name.toLowerCase(), { name, n, m: cv.getUint16(p + 10, true), c: cv.getUint32(p + 20, true), o: cv.getUint32(p + 42, true) });
        p += 46 + n + cv.getUint16(p + 30, true) + cv.getUint16(p + 32, true);
      }
      const bytes = async (f) => {
        let d = await read(f.o, 30 + f.n + 256 + f.c);
        const v = view(d);
        const s = 30 + v.getUint16(26, true) + v.getUint16(28, true);
        if (s + f.c > d.length) d = await read(f.o, s + f.c);
        const raw = d.slice(s, s + f.c);
        return f.m === 0 ? raw : u8(new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))));
      };
      const find = (n) => files.get(n.toLowerCase());
      return { files, find, bytes, text: async (f) => new TextDecoder().decode(await bytes(f)) };
    };
    const resolve = (base, href) => {
      let h = href.split('#')[0];
      try {
        h = decodeURIComponent(h);
      } catch {}
      if (h.startsWith('/')) return h.slice(1);
      const parts = base.split('/').slice(0, -1);
      for (const s of h.split('/')) s === '..' ? parts.pop() : s && s !== '.' && parts.push(s);
      return parts.join('/');
    };
    // strict = false: the picture was only guessed, so accept it only if it is shaped like a cover.
    const thumb = async (data, strict) => {
      const bmp = await createImageBitmap(new Blob([data]));
      const ratio = bmp.height / bmp.width;
      if (bmp.width < 60 || (!strict && (bmp.width < 150 || ratio < 1.1 || ratio > 2.2))) return null;
      const w = Math.min(300, bmp.width);
      const c = new OffscreenCanvas(w, Math.max(1, Math.round(w * ratio)));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      return c.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
    };
    const extract = async (b) => {
      const z = await openZip(b);
      let opfFile;
      const cont = z.find('META-INF/container.xml');
      if (cont) opfFile = z.find((await z.text(cont)).match(/full-path\s*=\s*["']([^"']+)/)?.[1] || '');
      opfFile ||= [...z.files.values()].find((f) => /\.opf$/i.test(f.name));
      if (!opfFile) throw new Error('nėra OPF');
      const opf = new DOMParser().parseFromString(await z.text(opfFile), 'application/xml');
      const q = (n) => [...opf.getElementsByTagNameNS('*', n)];
      const txt = (n) => q(n).map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const meta = {
        title: txt('title')[0],
        author: txt('creator').join(', ') || undefined,
        description: txt('description')[0] && new DOMParser().parseFromString(txt('description')[0], 'text/html').body.textContent.trim().slice(0, 2000),
        language: txt('language')[0],
        publisher: txt('publisher')[0],
        year: txt('date').join(' ').match(/\b(1[4-9]\d\d|20\d\d)\b/)?.[1],
        subjects: txt('subject').slice(0, 8),
      };

      const items = q('item');
      const at = (i, a) => i?.getAttribute(a) || '';
      const isImg = (i) => /^image\/(?!svg)/.test(at(i, 'media-type'));
      const path = (i) => resolve(opfFile.name, at(i, 'href'));
      const tryImg = async (p, strict) => {
        const f = p && z.find(p);
        if (!f || f.c > 25e6) return null;
        return thumb(await z.bytes(f), strict).catch(() => null);
      };
      const pageImg = async (p) => {
        const f = p && z.find(p);
        if (!f || f.c > 200000) return '';
        const m = (await z.text(f)).match(/<(?:\w+:)?(?:img|image)\b[^>]*?(?:src|href)\s*=\s*["']([^"']+)["']/i);
        return m ? resolve(p, m[1]) : '';
      };
      const coverId = at(q('meta').find((m) => at(m, 'name') === 'cover'), 'content');
      const named = [
        items.find((i) => at(i, 'properties').split(/\s+/).includes('cover-image')),
        items.find((i) => coverId && at(i, 'id') === coverId && isImg(i)),
        items.find((i) => isImg(i) && /cover|virsel/i.test(at(i, 'id') + at(i, 'href'))),
      ].filter(Boolean);
      let cover = null;
      for (const i of named) if ((cover ||= await tryImg(path(i), true))) break;
      if (!cover) {
        const ref = q('reference').find((r) => /cover/i.test(at(r, 'type')));
        const spine = q('itemref').slice(0, 3).map((r) => items.find((i) => at(i, 'id') === at(r, 'idref')));
        const pages = [ref && path(ref), ...items.filter((i) => /cover|title/i.test(at(i, 'id')) && /html/.test(at(i, 'media-type'))).slice(0, 1).map(path), ...spine.filter(Boolean).map(path)];
        for (const p of new Set(pages.filter(Boolean))) if ((cover = await tryImg(await pageImg(p), false))) break;
      }
      if (!cover) for (const i of items.filter(isImg).slice(0, 3)) if ((cover = await tryImg(path(i), false))) break;
      return { meta, cover };
    };

    // ---- workers ---------------------------------------------------------------------
    const key = (b) => `${b.id}|${b.modified}`;
    const result = new Map();
    const limit = window.__lentynaLimit || books.length;
    const queue = window.__lentynaPick ? books.filter(window.__lentynaPick).slice(0, limit) : books.slice(0, limit);
    S.total = queue.length;
    S.errorList = [];
    let next = 0;
    const worker = async () => {
      while (next < queue.length && !window.__lentynaStop) {
        const b = queue[next++];
        try {
          let r = await load(key(b));
          if (r) S.reused++;
          else {
            r = await extract(b);
            await save(key(b), r);
          }
          result.set(b.id, r);
          if (r.cover) S.covers++;
        } catch (e) {
          S.errors++;
          if (S.errorList.length < 40) S.errorList.push(`${b.name}: ${e.message}`);
        }
        S.done++;
        if (S.done % 100 === 0) console.log(`Lentyna: ${S.done} / ${S.total}, viršelių ${S.covers}`);
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    if (window.__lentynaStop || window.__lentynaDry) {
      S.state = 'stopped';
      return;
    }

    // ---- package: uncompressed ZIP ---------------------------------------------------
    S.state = 'zip';
    const table = Uint32Array.from({ length: 256 }, (_, n) => {
      for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
      return n >>> 0;
    });
    const crc = (d) => {
      let c = ~0;
      for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 255] ^ (c >>> 8);
      return ~c >>> 0;
    };
    const parts = [];
    const central = [];
    let offset = 0;
    const add = async (name, blob) => {
      const n = new TextEncoder().encode(name);
      const sum = crc(await u8(blob));
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 20, true);
      h.setUint16(8, 0x0800, true);
      h.setUint16(14, 0x21, true);
      h.setUint32(16, sum, true);
      h.setUint32(20, blob.size, true);
      h.setUint32(24, blob.size, true);
      h.setUint16(28, n.length, true);
      h.setUint32(42, offset, true);
      const l = new Uint8Array(30);
      l.set(new Uint8Array(h.buffer, 6, 24), 4);
      new DataView(l.buffer).setUint32(0, 0x04034b50, true);
      parts.push(l, n, blob);
      central.push(new Uint8Array(h.buffer), n);
      offset += 30 + n.length + blob.size;
    };
    const rows = books.map((b) => ({ ...b, ...(result.has(b.id) ? { meta: result.get(b.id).meta, cover: !!result.get(b.id).cover } : {}) }));
    await add('lentyna-katalogas.json', new Blob([JSON.stringify({ source: 'lentyna-catalog', version: 2, host: location.host, root, exportedAt: new Date().toISOString(), books: rows })]));
    for (const b of books) if (result.get(b.id)?.cover) await add(`covers/${b.id}.jpg`, result.get(b.id).cover);
    const cdSize = central.reduce((s, x) => s + x.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, central.length / 2, true);
    end.setUint16(10, central.length / 2, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    const zip = new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
    S.size = zip.size;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(zip), download: 'lentyna-virseliai.zip' });
    document.body.append(a);
    a.click();
    a.remove();
    S.state = 'done';
    console.log(`Lentyna: baigta – ${books.length} knygų, ${S.covers} viršelių, klaidų ${S.errors}`);
  } catch (e) {
    S.state = `error: ${e.message}`;
    console.error('Lentyna:', e);
  }
})();
