/**
 * Re-encode a photo through a <canvas> before upload.
 * Why: phone photos carry EXIF metadata, often including GPS coordinates of your home or gym.
 * Drawing pixels to a canvas and exporting a new JPEG keeps only the pixels.
 * (The server strips metadata too; this is the first line of defence.)
 */
export async function reencodeImage(file: Blob, maxSide = 2048, quality = 0.88): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode image"))), "image/jpeg", quality),
  );
}
