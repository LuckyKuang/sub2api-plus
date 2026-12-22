import JSZip from 'jszip'
import { saveAs } from 'file-saver'

export async function downloadZip(files: Array<{ name: string; data: Blob | string | Uint8Array }>, filename: string): Promise<void> {
  const zip = new JSZip()
  for (const file of files) zip.file(file.name, file.data)
  const blob = await zip.generateAsync({ type: 'blob' })
  saveAs(blob, filename)
}

export async function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob) })
}

export function createManagedObjectURL(blob: Blob): { url: string; revoke(): void } {
  const url = URL.createObjectURL(blob)
  let revoked = false
  return { url, revoke: () => { if (!revoked) { URL.revokeObjectURL(url); revoked = true } } }
}
