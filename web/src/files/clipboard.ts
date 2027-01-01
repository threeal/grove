/**
 * Returns whether the page may write images to the clipboard, which browsers allow only on
 * `localhost` or over HTTPS.
 *
 * @returns Whether {@link copyImage} can work.
 */
export function canCopyImages(): boolean {
  return window.isSecureContext;
}

/**
 * Copies an image to the clipboard as PNG, the only image format that browsers reliably accept.
 *
 * @param url - The image's URL.
 * @returns A promise that resolves once the image is copied, or rejects if it can't be loaded or
 *   the browser refuses to copy it.
 */
export async function copyImage(url: string): Promise<void> {
  // The image is passed as a promise, since some browsers allow writing to the clipboard only right
  // after a click, not after waiting for the image to load.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": loadPng(url) })]);
}

async function loadPng(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`loading the image failed with status ${response.status}`);
  const blob = await response.blob();
  return blob.type === "image/png" ? blob : convertToPng(blob);
}

async function convertToPng(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => {
        if (png) resolve(png);
        else reject(new Error("the image can't be converted to PNG"));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
