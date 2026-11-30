export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public data?: any) { super(message); }
  get isNetwork() { return this.status === 0; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: Blob; contentType?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-requested-with': 'fetch' };
  let body: BodyInit | undefined;
  if (opts.raw) { body = opts.raw; headers['content-type'] = opts.contentType || opts.raw.type; }
  else if (opts.body !== undefined) { body = JSON.stringify(opts.body); headers['content-type'] = 'application/json'; }
  let res: Response;
  try {
    res = await fetch('/api' + path, { method: opts.method || (body ? 'POST' : 'GET'), headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network', 'You appear to be offline.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'error', data?.message || `Request failed (${res.status})`, data);
  return data as T;
}

/** Resize + re-encode an image client-side before upload (saves mobile data, strips EXIF metadata). */
export async function prepareImage(file: File, max = 800): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process image'))), 'image/jpeg', 0.85));
}

export const photoUrl = (id?: string | null) => (id ? `/api/photos/${id}` : null);
