/* Little Ledger — fotos de los movimientos en IndexedDB.
 *
 *   savePhoto(blob)     → Promise<id>      reduce a ≤ 1280 px (lado mayor) en JPEG y guarda
 *   getPhotoURL(id)     → Promise<string|null>  URL de objeto (quien la pide la revoca)
 *   getPhoto(id)        → Promise<Blob|null>
 *   deletePhoto(id)     → Promise<void>
 *   resizeImage(blob, { max, quality }) → Promise<Blob>
 *   fitSize(w, h, max)  → { width, height }  (función pura)
 *
 * Base: 'll_photos', almacén 'photos' con { id, blob, createdAt }.
 * Los ids de foto son los que se guardan en tx.photoIds.
 */

const DB_NAME = 'll_photos';
const DB_VERSION = 1;
const STORE = 'photos';
export const MAX_SIDE = 1280;
const QUALITY = 0.82;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Este navegador no permite guardar fotos.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('No se pudo abrir el almacén de fotos.'));
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

async function run(mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    const request = action(store);
    if (request) request.onsuccess = () => { result = request.result; };
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error('No se pudo acceder a las fotos.'));
    tx.onabort = () => reject(tx.error || new Error('Se canceló el acceso a las fotos.'));
  });
}

function newId() {
  const random = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
    : Math.random().toString(36).slice(2, 14);
  return `p_${Date.now().toString(36)}_${random}`;
}

/* Tamaño final manteniendo proporción; nunca agranda. */
export function fitSize(width, height, max = MAX_SIDE) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const side = Math.max(w, h);
  if (side <= max) return { width: w, height: h };
  const scale = max / side;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      /* Algunos Safari no aceptan opciones: se intenta con <img>. */
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

export async function resizeImage(blob, { max = MAX_SIDE, quality = QUALITY } = {}) {
  if (!(blob instanceof Blob)) throw new Error('La foto no es válida.');
  const image = await decode(blob);
  const sourceW = image.width || image.naturalWidth;
  const sourceH = image.height || image.naturalHeight;
  const { width, height } = fitSize(sourceW, sourceH, max);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  if (typeof image.close === 'function') image.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (out) => (out ? resolve(out) : reject(new Error('No se pudo comprimir la foto.'))),
      'image/jpeg',
      quality
    );
  });
}

export async function savePhoto(blob) {
  const jpeg = await resizeImage(blob);
  const id = newId();
  await run('readwrite', (store) => store.put({ id, blob: jpeg, createdAt: new Date().toISOString() }));
  return id;
}

export async function getPhoto(id) {
  if (!id) return null;
  const record = await run('readonly', (store) => store.get(String(id)));
  return record?.blob || null;
}

export async function getPhotoURL(id) {
  const blob = await getPhoto(id);
  return blob ? URL.createObjectURL(blob) : null;
}

export async function deletePhoto(id) {
  if (!id) return;
  await run('readwrite', (store) => store.delete(String(id)));
}
