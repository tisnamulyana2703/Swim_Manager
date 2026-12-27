/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const DEFAULT_LOGO_SIZE = 56;
export const MIN_LOGO_SIZE = 28;
export const MAX_LOGO_SIZE = 140;
export const MAX_LOGO_DATA_LENGTH = 260000;

export function clampLogoSize(size?: number): number {
  if (typeof size !== 'number' || Number.isNaN(size)) {
    return DEFAULT_LOGO_SIZE;
  }
  return Math.min(MAX_LOGO_SIZE, Math.max(MIN_LOGO_SIZE, Math.round(size)));
}

export function sanitizeLogoSrc(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > MAX_LOGO_DATA_LENGTH) return '';
  if (
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('data:image/gif;base64,') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return trimmed;
  }
  return '';
}

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export async function compressLogoFile(file: File): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Format file harus PNG, JPG, WEBP, atau GIF.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran file maksimal 5 MB.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak dapat dimuat.'));
    el.src = dataUrl;
  });

  const maxDim = 300;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  let output = canvas.toDataURL('image/png');
  if (output.length > MAX_LOGO_DATA_LENGTH) {
    output = canvas.toDataURL('image/webp', 0.85);
  }
  if (output.length > MAX_LOGO_DATA_LENGTH) {
    output = canvas.toDataURL('image/jpeg', 0.82);
  }
  if (output.length > MAX_LOGO_DATA_LENGTH) {
    throw new Error('Gambar setelah dikompresi masih terlalu besar. Gunakan gambar yang lebih sederhana atau tautan URL.');
  }

  return output;
}
