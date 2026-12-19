const endpoint = `${import.meta.env.BASE_URL}api/media`;
const stock = new Map();
const records = new Map();
let loading;
let loaded = false;
let revision = 0;
export const mediaChanges = new EventTarget();
export const metadataFields = [
  ['title', 'Title', 160],
  ['alt', 'Alt text', 300],
  ['caption', 'Caption', 500],
  ['description', 'Description', 2000],
];

export function registerStockImages(modules) {
  for (const module of modules) {
    for (const field of module.fields.flatMap((field) => field.fields ?? [field])) {
      if (field.type === 'image' && field.default) stock.set(field.default.id, field.default);
    }
    for (const repeater of module.fields.filter(({ defaultRows }) => defaultRows)) {
      for (const row of repeater.defaultRows) {
        for (const field of repeater.fields) {
          const image = row[field.name];
          if (field.type === 'image' && image?.id) stock.set(image.id, image);
        }
      }
    }
  }
}

export function getMedia(id) {
  if (stock.has(id)) return { ...stock.get(id), ...records.get(id) };
  return records.get(id);
}

export function listMedia() {
  return [...new Set([...records.keys(), ...stock.keys()])].map(getMedia);
}

export function isUpload(id) {
  return /^[a-f0-9]{32}$/.test(id);
}

export function isMissingUpload(id) {
  return loaded && isUpload(id) && !records.has(id);
}

export function mediaSource(id) {
  if (stock.has(id)) return `${import.meta.env.BASE_URL}preview-media/${id.slice(6)}.webp`;
  if (isUpload(id) && !isMissingUpload(id)) return `${endpoint}/${id}`;
  return '';
}

async function request(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? 'The media library is unavailable.');
  }
  if (response.status !== 204) return response.json();
}

function update(image) {
  revision++;
  records.set(image.id, image);
  mediaChanges.dispatchEvent(new Event('change'));
  return getMedia(image.id);
}

export function loadMedia() {
  loading ??= (async () => {
    let started;
    let images;
    do {
      started = revision;
      images = await request(endpoint);
    } while (started !== revision);
    records.clear();
    for (const image of images) records.set(image.id, image);
    loaded = true;
    mediaChanges.dispatchEvent(new Event('change'));
  })().finally(() => { loading = undefined; });
  return loading;
}

export async function uploadMedia(file) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, WebP, or GIF image.');
  }
  if (file.size > 8 * 1024 * 1024) throw new Error('Images must be 8 MB or smaller.');
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
  } catch {
    throw new Error('This image could not be read. Choose a complete image file.');
  }
  return update(await request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': file.type, 'X-Media-Filename': encodeURIComponent(file.name) },
    body: file,
  }));
}

export async function saveMediaMetadata(id, metadata) {
  return update(await request(`${endpoint}/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  }));
}

export async function deleteMedia(ids) {
  await request(endpoint, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  revision++;
  for (const id of ids) records.delete(id);
  mediaChanges.dispatchEvent(new Event('change'));
}

export function paintMediaImage(img, id, thumbnail = false) {
  const source = mediaSource(id);
  img.hidden = !source;
  if (source) {
    if (img.getAttribute('src') !== source) img.src = source;
  } else {
    img.removeAttribute('src');
  }
  const metadata = getMedia(id);
  img.alt = thumbnail ? '' : metadata?.alt ?? '';
  if (!thumbnail && metadata?.title) img.title = metadata.title;
  else img.removeAttribute('title');
}

export function refreshMedia(root) {
  for (const img of root.querySelectorAll('[data-media-image]')) {
    paintMediaImage(img, img.dataset.mediaImage, img.hasAttribute('data-media-thumbnail'));
  }
  for (const label of root.querySelectorAll('[data-media-label]')) {
    const id = label.dataset.mediaLabel;
    label.textContent = getMedia(id)?.title || (id ? 'Image' : 'No image selected');
  }
}
