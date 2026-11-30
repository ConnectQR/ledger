/* Little Ledger · Ahorro — lector XLSX mínimo, sin dependencias.
   Funciona igual en Node (>= 18) y en el navegador: sin DOMParser. */

const td = new TextDecoder('utf-8');

function u16(v, o) { return v.getUint16(o, true); }
function u32(v, o) { return v.getUint32(o, true); }

/** Lee el directorio central del ZIP → Map nombre → { method, csize, offset }. */
function readZipDirectory(buf) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (u32(view, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('El archivo no es un Excel (.xlsx) válido.');
  const count = u16(view, eocd + 10);
  let p = u32(view, eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || u32(view, p) !== 0x02014b50) {
      throw new Error('El archivo Excel está dañado o incompleto.');
    }
    const method = u16(view, p + 10);
    const csize = u32(view, p + 20);
    const nameLen = u16(view, p + 28);
    const extraLen = u16(view, p + 30);
    const commentLen = u16(view, p + 32);
    const offset = u32(view, p + 42);
    const name = td.decode(buf.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, { method, csize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este navegador no puede abrir archivos Excel. Actualízalo e inténtalo de nuevo.');
  }
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readEntry(buf, entries, name) {
  const e = entries.get(name);
  if (!e) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (u32(view, e.offset) !== 0x04034b50) throw new Error('El archivo Excel está dañado o incompleto.');
  const nameLen = u16(view, e.offset + 26);
  const extraLen = u16(view, e.offset + 28);
  const start = e.offset + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + e.csize);
  let out;
  if (e.method === 0) out = raw;
  else if (e.method === 8) out = await inflateRaw(raw);
  else throw new Error('El archivo Excel usa una compresión no admitida.');
  return td.decode(out);
}

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (m, g) => {
    if (g[0] === '#') {
      const cp = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[g];
  });
}

function attr(tag, name) {
  const m = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(tag);
  return m ? decodeEntities(m[1] !== undefined ? m[1] : m[2]) : null;
}

/** Concatena los <t> de un fragmento (ignora la fonética <rPh>). */
function textOf(xml) {
  xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
  let m;
  while ((m = re.exec(xml))) out += m[1] ? decodeEntities(m[1]) : '';
  return out;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const out = [];
  const re = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
  let m;
  while ((m = re.exec(xml))) out.push(m[1] ? textOf(m[1]) : '');
  return out;
}

function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSheet(xml, shared) {
  const rows = [];
  const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm;
  let rowCounter = 0;
  while ((rm = rowRe.exec(xml))) {
    const rAttr = attr(rm[1], 'r');
    const rowIdx = rAttr ? parseInt(rAttr, 10) - 1 : rowCounter;
    rowCounter = rowIdx + 1;
    const cells = [];
    const body = rm[2] || '';
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let colCounter = 0;
    while ((cm = cellRe.exec(body))) {
      const ref = attr(cm[1], 'r');
      let col = colCounter;
      if (ref) {
        const mm = /^([A-Za-z]+)/.exec(ref);
        if (mm) col = colIndex(mm[1].toUpperCase());
      }
      colCounter = col + 1;
      const t = attr(cm[1], 't');
      const inner = cm[2] || '';
      let value = null;
      if (t === 'inlineStr') {
        value = textOf(inner);
      } else {
        const vm = /<v\b[^>]*?(?:\/>|>([\s\S]*?)<\/v>)/.exec(inner);
        const v = vm && vm[1] !== undefined ? decodeEntities(vm[1]) : null;
        if (v !== null && v !== '') {
          if (t === 's') value = shared[parseInt(v, 10)] ?? null;
          else if (t === 'str' || t === 'e') value = v;
          else if (t === 'b') value = v === '1' ? 1 : 0;
          else { const num = Number(v); value = Number.isNaN(num) ? v : num; }
        }
      }
      cells[col] = value;
    }
    for (let i = 0; i < cells.length; i++) if (cells[i] === undefined) cells[i] = null;
    while (rows.length < rowIdx) rows.push([]);
    rows[rowIdx] = cells;
  }
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  for (const r of rows) while (r.length < width) r.push(null);
  return rows;
}

function resolveTarget(target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = ('xl/' + target).split('/');
  const out = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/');
}

export async function readWorkbook(arrayBuffer) {
  const notXlsx = 'El archivo no es un Excel (.xlsx) válido.';
  let buf;
  if (arrayBuffer instanceof Uint8Array) buf = arrayBuffer;
  else if (arrayBuffer && arrayBuffer.buffer instanceof ArrayBuffer && ArrayBuffer.isView(arrayBuffer)) {
    buf = new Uint8Array(arrayBuffer.buffer, arrayBuffer.byteOffset, arrayBuffer.byteLength);
  } else if (arrayBuffer instanceof ArrayBuffer || Object.prototype.toString.call(arrayBuffer) === '[object ArrayBuffer]') {
    buf = new Uint8Array(arrayBuffer);
  } else throw new Error(notXlsx);
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error(notXlsx);

  const entries = readZipDirectory(buf);
  const wbXml = await readEntry(buf, entries, 'xl/workbook.xml');
  if (!wbXml) throw new Error(notXlsx);
  const relsXml = (await readEntry(buf, entries, 'xl/_rels/workbook.xml.rels')) || '';
  const shared = parseSharedStrings(await readEntry(buf, entries, 'xl/sharedStrings.xml'));

  const rels = new Map();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(m[1], 'Id');
    const target = attr(m[1], 'Target');
    if (id && target) rels.set(id, resolveTarget(target));
  }

  const sheets = [];
  let idx = 0;
  for (const m of wbXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    idx++;
    const name = attr(m[1], 'name');
    const rid = attr(m[1], 'r:id') || attr(m[1], 'id');
    const path = (rid && rels.get(rid)) || `xl/worksheets/sheet${idx}.xml`;
    const xml = await readEntry(buf, entries, path);
    sheets.push({ name: name ?? `Hoja${idx}`, rows: xml ? parseSheet(xml, shared) : [] });
  }
  return { sheets };
}
