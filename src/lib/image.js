// Shrinks a picture on the device before it's sent: at most 1280 pixels on the longest side, as
// a JPEG. Smaller pictures cost less to read and upload faster, and redrawing it drops hidden
// details such as the location a phone may store in a photo.
export async function shrinkImage(file, maxSide = 1280) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { mimeType: "image/jpeg", image: dataUrl.slice(dataUrl.indexOf(",") + 1) };
}
