const IMAGE_PATTERN = /\.(?:apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i;

/**
 * Returns whether a file is an image that browsers can show, judged by its extension.
 *
 * @param name - The file's name.
 * @returns Whether the file is an image.
 */
export function isImage(name: string): boolean {
  return IMAGE_PATTERN.test(name);
}
