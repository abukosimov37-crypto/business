import { api } from './client'
import type { Photo } from './types'
import { compressImage } from '../lib/image'

/** Сжимает фото на телефоне и загружает по одному (стабильнее на слабой сети) */
export async function uploadPhotos(productId: number, files: File[], onProgress?: (done: number) => void) {
  const out: Photo[] = []
  for (const f of files) {
    const blob = await compressImage(f)
    const fd = new FormData()
    fd.append('file', blob, 'photo.jpg')
    out.push(await api<Photo>(`/api/products/${productId}/photos`, { method: 'POST', body: fd }))
    onProgress?.(out.length)
  }
  return out
}
