const DB_NAME = 'sub2api-image-preview-cache'
const STORE = 'previews'

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function readPreview(key: string): Promise<Blob | undefined> {
  if (!('indexedDB' in window)) return undefined
  try {
    const db = await openDB()
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      request.onsuccess = () => resolve(request.result as Blob | undefined)
      request.onerror = () => reject(request.error)
    })
  } catch { return undefined }
}

export async function writePreview(key: string, blob: Blob): Promise<void> {
  if (!('indexedDB' in window)) return
  try {
    const db = await openDB()
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      transaction.objectStore(STORE).put(blob, key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
    })
  } catch { /* Cache failures must never hide a generated image. */ }
}
