'use strict';
/* A small .xlsx reader and writer, so nothing has to be downloaded. */
const Xlsx = (() => {
  const enc = new TextEncoder(), crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const parts = [], cen = []; let off = 0;
    const head = (sig, n, b, extra) => { const h = new DataView(new ArrayBuffer(sig === 0x04034b50 ? 30 : 46)), c = sig === 0x02014b50 ? 2 : 0; h.setUint32(0, sig, 1); if (c) h.setUint16(4, 20, 1); h.setUint16(4 + c, 20, 1); h.setUint16(6 + c, 0x800, 1); h.setUint16(12 + c, 33, 1); h.setUint32(14 + c, crc(b), 1); h.setUint32(18 + c, b.length, 1); h.setUint32(22 + c, b.length, 1); h.setUint16(26 + c, n.length, 1); if (c) h.setUint32(42, extra, 1); return new Uint8Array(h.buffer); };
    for (const [name, text] of files) { const n = enc.encode(name), b = enc.encode(text), h = head(0x04034b50, n, b); parts.push(h, n, b); cen.push(head(0x02014b50, n, b, off), n); off += h.length + n.length + b.length; }
    const size = cen.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, 1); e.setUint16(8, files.length, 1); e.setUint16(10, files.length, 1); e.setUint32(12, size, 1); e.setUint32(16, off, 1);
    return new Blob([...parts, ...cen, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const X = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const col = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  function write(rows, rtl) {
    const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', K = 'http://schemas.openxmlformats.org/package/2006/';
    const body = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => v === '' || v == null ? '' : typeof v === 'number' ? `<c r="${col(x)}${y + 1}"><v>${v}</v></c>` : `<c r="${col(x)}${y + 1}" t="inlineStr"${y ? '' : ' s="1"'}><is><t xml:space="preserve">${X(v)}</t></is></c>`).join('')}</row>`).join('');
    return zip([['[Content_Types].xml', `${H}<Types xmlns="${K}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${K}relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook ${M} xmlns:r="${R}"><sheets><sheet name="Entries" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${K}relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet ${M}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
      ['xl/worksheets/sheet1.xml', `${H}<worksheet ${M}><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${rows[0].length}" width="16" customWidth="1"/></cols><sheetData>${body}</sheetData></worksheet>`]]);
  }
  async function unzip(buf) {
    const d = new DataView(buf), n = buf.byteLength; let e = n - 22; while (e >= 0 && d.getUint32(e, 1) !== 0x06054b50) e--; if (e < 0) throw { code: 'badFile' };
    const out = {}; let p = d.getUint32(e + 16, 1);
    for (let i = d.getUint16(e + 10, 1); i--;) { const m = d.getUint16(p + 10, 1), cs = d.getUint32(p + 20, 1), nl = d.getUint16(p + 28, 1), xl = d.getUint16(p + 30, 1), cl = d.getUint16(p + 32, 1), lo = d.getUint32(p + 42, 1), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
      out[name] = async () => { const s = lo + 30 + d.getUint16(lo + 26, 1) + d.getUint16(lo + 28, 1), b = new Uint8Array(buf, s, cs); return m === 0 ? new TextDecoder().decode(b) : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); }; p += 46 + nl + xl + cl; }
    return out;
  }
  const kids = (n, t) => [...n.getElementsByTagName('*')].filter(x => x.localName === t);
  async function read(file) { // rows of strings and numbers from .xlsx, .csv or .tsv
    const buf = await file.arrayBuffer(), h = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    if (h[0] === 0xD0 && h[1] === 0xCF) throw { code: 'oldXls' };
    if (h[0] !== 0x50 || h[1] !== 0x4B) { let t = new TextDecoder(h[0] === 0xFF ? 'utf-16le' : 'utf-8').decode(buf).replace(/^\ufeff/, ''); const l = t.split('\n')[0], sep = l.includes('\t') ? '\t' : l.split(';').length > l.split(',').length ? ';' : ',', rows = [[]]; let v = '', q = false;
      for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; } else if (c === '"' && !v) q = true; else if (c === sep) { rows.at(-1).push(v); v = ''; } else if (c === '\n') { rows.at(-1).push(v.replace(/\r$/, '')); v = ''; rows.push([]); } else v += c; }
      rows.at(-1).push(v); return rows; }
    const z = await unzip(buf), xml = async k => z[k] ? new DOMParser().parseFromString(await z[k](), 'application/xml') : null, ss = await xml('xl/sharedStrings.xml');
    const str = ss ? kids(ss, 'si').map(s => kids(s, 't').map(t => t.textContent).join('')) : [], name = Object.keys(z).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1))[0], sh = await xml(name); if (!sh) throw { code: 'badFile' };
    return kids(sh, 'row').map(r => { const o = []; let i = 0; for (const c of [...r.children]) { const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/); if (ref) i = [...ref[0]].reduce((s, x) => s * 26 + x.charCodeAt(0) - 64, 0) - 1; const t = c.getAttribute('t'), v = kids(c, 'v')[0]?.textContent; o[i++] = t === 's' ? str[+v] ?? '' : t === 'inlineStr' ? kids(c, 't').map(x => x.textContent).join('') : t === 'str' || t === 'b' ? v ?? '' : v == null || v === '' ? '' : +v; } return Array.from(o, x => x ?? ''); });
  }
  /* Money Manager layout: Date, Account, Category, Subcategory, Note, [base currency], Income/Expense, Description, Amount, Currency, Account */
  function plan(rows, dmy) {
    const hi = rows.findIndex(r => r.some(c => /^date|^period|تاريخ/i.test(String(c).trim())) && r.some(c => /^(account|asset)/i.test(String(c).trim()))); if (hi < 0) throw { code: 'badCols' };
    const H = rows[hi].map(c => String(c).trim().toLowerCase()), f = (...n) => { for (const x of n) { const i = H.findIndex(h => h === x); if (i >= 0) return i; } return -1; };
    const C = { d: f('date', 'period'), a: f('account', 'accounts', 'asset', 'assets'), c: f('category', 'main category'), s: f('subcategory', 'sub category'), n: f('note', 'contents'), y: f('income/expense', 'type'), ds: f('description', 'details'), am: f('amount', 'amount sub'), cu: f('currency') };
    if (C.d < 0 || C.a < 0 || C.y < 0) throw { code: 'badCols' };
    const bi = H.findIndex((h, i) => i < C.y && i > C.c && /^[a-z]{3}$/.test(h)), body = rows.slice(hi + 1), D = v => String(v).match(/^\s*(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/);
    const amb = !body.some(r => { const m = D(r[C.d] ?? ''); return m && m[1].length < 3 && (+m[1] > 12 || +m[2] > 12); }) && body.some(r => D(r[C.d] ?? '')?.[1].length < 3);
    if (dmy === undefined) dmy = body.some(r => { const m = D(r[C.d] ?? ''); return m && m[1].length < 3 && +m[1] > 12; });
    const p2 = n => String(n).padStart(2, '0'), date = v => { if (typeof v === 'number' && v > 20000 && v < 80000) { const x = new Date(Math.round((Math.floor(v) - 25569) * 864e5)); return x.getUTCFullYear() + '-' + p2(x.getUTCMonth() + 1) + '-' + p2(x.getUTCDate()); }
      const m = D(v); if (!m) return ''; let [, a, b, c] = m; if (a.length < 3) [a, b, c] = dmy ? [c, b, a] : [c, a, b]; if (a.length === 2) a = '20' + a; const t = new Date(+a, +b - 1, +c); return +b >= 1 && +b <= 12 && t.getDate() === +c ? a + '-' + p2(b) + '-' + p2(c) : ''; };
    const N = v => typeof v === 'number' ? v : v === '' || v == null ? NaN : parseFloat(String(v).replace(/[^\d.\-]/g, '')), out = []; let skipped = 0;
    for (const r of body) { if (!r.some(c => c !== '')) continue; const g = k => C[k] < 0 ? '' : String(r[C[k]] ?? '').trim(), ty = g('y').toLowerCase(), d = date(r[C.d]), b = bi < 0 ? NaN : N(r[bi]), am = C.am < 0 ? b : N(r[C.am]);
      const y = /balance|modif/.test(ty) ? 'a' : /transfer/.test(ty) ? /in\b/.test(ty) ? '' : 't' : /^inc|دخل/.test(ty) ? 'i' : /^exp|مصروف/.test(ty) ? 'e' : '', amt = isFinite(am) ? am : b;
      if (!y || !d || !isFinite(amt) || !amt || !g('a') || (y === 't' && !g('c'))) { skipped++; continue; }
      out.push({ y, d, amt: y === 'a' ? (/exp/.test(ty) ? -1 : 1) * Math.abs(amt) : Math.abs(amt), base: isFinite(b) ? Math.abs(b) : null, cur: /^[A-Za-z]{3}$/.test(g('cu')) ? g('cu').toUpperCase() : bi >= 0 ? H[bi].toUpperCase() : '', acc: g('a'), cat: g('c').replace(/^[^\p{L}\p{N}]+/u, '') || g('c'), sub: g('s'), note: [g('n'), g('ds')].filter((v, i, a) => v && a.indexOf(v) === i).join(' - ').slice(0, 300) }); }
    return { list: out, skipped, dmy, amb };
  }
  return { write, read, plan };
})();
