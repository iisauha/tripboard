const MAX_CHARS = 590_000 // The database refuses anything over 600,000.

// Shrinks a photo and redraws it, which also drops hidden data such as where it was taken.
export async function shrinkPhoto(file: File) {
  const photo = await createImageBitmap(file)
  for (const [width, quality] of [[1200, 0.82], [1200, 0.65], [900, 0.6], [600, 0.5]] as const) {
    const scale = Math.min(1, width / Math.max(photo.width, photo.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(photo.width * scale)
    canvas.height = Math.round(photo.height * scale)
    canvas.getContext('2d')!.drawImage(photo, 0, 0, canvas.width, canvas.height)
    const image = canvas.toDataURL('image/jpeg', quality)
    if (image.length <= MAX_CHARS) return image
  }
  throw new Error('too big')
}
