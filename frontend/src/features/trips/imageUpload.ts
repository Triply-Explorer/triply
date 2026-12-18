/** Photos larger than this (or wider/taller than MAX_SIDE) are scaled down before upload. */
const UPLOAD_TARGET_BYTES = 2_500_000
const MAX_SIDE = 1920
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']

/**
 * Makes a phone photo fit the 3 MB limit: big or very large images are redrawn as a JPEG of at
 * most 1920 px on the long side. Small JPEG/PNG/WebP files are sent unchanged.
 */
export async function prepareImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('not-an-image')
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (bitmap === null) {
    if (ACCEPTED.includes(file.type) && file.size <= UPLOAD_TARGET_BYTES) return file
    throw new Error('not-an-image')
  }
  const longSide = Math.max(bitmap.width, bitmap.height)
  if (ACCEPTED.includes(file.type) && file.size <= UPLOAD_TARGET_BYTES && longSide <= MAX_SIDE) {
    bitmap.close()
    return file
  }
  const scale = Math.min(1, MAX_SIDE / longSide)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.85),
  )
  if (blob === null) throw new Error('not-an-image')
  return blob
}
