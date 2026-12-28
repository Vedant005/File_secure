export async function stripImageExif(file: File): Promise<Uint8Array> {
  const supported = ["image/jpeg", "image/png", "image/webp"];
  if (!supported.includes(file.type)) {
    return new Uint8Array(await file.arrayBuffer());
  }

  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return new Uint8Array(await file.arrayBuffer());
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, file.type, 0.95)
  );
  if (!blob) return new Uint8Array(await file.arrayBuffer());
  return new Uint8Array(await blob.arrayBuffer());
}
