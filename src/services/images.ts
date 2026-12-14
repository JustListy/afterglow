const storeName = 'uploads'
const maxInputSize = 12 * 1024 * 1024
const maxOutputSize = 900 * 1024

async function openImages() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('afterglow.assets', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withImages<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, receive: (result: T) => void) => void,
) {
  const db = await openImages()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode)
      let result: T
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
      operation(transaction.objectStore(storeName), (next) => { result = next })
    })
  } finally {
    db.close()
  }
}

export async function readImages(ids: string[]) {
  return withImages<Map<string, Blob>>('readonly', (store, receive) => {
    const images = new Map<string, Blob>()
    receive(images)
    for (const id of ids) {
      const request = store.get(id)
      request.onsuccess = () => {
        if (request.result instanceof Blob) images.set(id, request.result)
      }
    }
  })
}

export async function storeImages(images: ReadonlyMap<string, Blob>) {
  if (!images.size) return
  await withImages<void>('readwrite', (store) => {
    for (const [id, image] of images) store.put(image, id)
  })
}

export async function deleteImages(ids: string[]) {
  if (!ids.length) return
  await withImages<void>('readwrite', (store) => {
    for (const id of ids) store.delete(id)
  })
}

export async function prepareImage(file: File, maxDimension: number): Promise<Blob> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error('Выберите JPEG, PNG, WebP или AVIF.')
  }
  if (file.size > maxInputSize) throw new Error('Изображение должно занимать не более 12 МБ.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('Изображение не удалось открыть.')
  }
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Браузер не поддерживает обработку изображения.')
    let dimension = maxDimension
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const scale = Math.min(dimension / Math.max(bitmap.width, bitmap.height), 1)
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84))
      if (blob && blob.size <= maxOutputSize) return blob
      dimension *= 0.7
    }
    throw new Error('Изображение не удалось сжать до 900 КБ.')
  } finally {
    bitmap.close()
  }
}
