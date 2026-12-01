const supportedTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxFileSize = 12 * 1024 * 1024;

async function photoTransaction(mode, operation) {
  // shortcut: same-browser image storage until private uploads are available.
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open('unque-visit-evidence', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('photos', mode);
      const request = operation(transaction.objectStore('photos'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export async function saveVisitPhoto(id, file) {
  if (!supportedTypes.includes(file.type) || file.size > maxFileSize) {
    throw new Error('Choose a JPEG, PNG or WebP photo under 12 MB.');
  }
  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new Error('This photo could not be opened. Choose another image.');
  }
  let blob;
  try {
    const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Re-encode pixels only. Original file metadata is discarded.
    blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
  } finally {
    image.close();
  }
  if (!blob) throw new Error('This photo could not be prepared. Choose another image.');
  try {
    await photoTransaction('readwrite', store => store.put(blob, id));
  } catch {
    throw new Error('This browser could not save the photo. Try a smaller image or remove it to finish the visit.');
  }
}

export function readVisitPhoto(id) {
  return photoTransaction('readonly', store => store.get(id));
}

export function deleteVisitPhoto(id) {
  return photoTransaction('readwrite', store => store.delete(id));
}
