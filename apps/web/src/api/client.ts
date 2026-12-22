import type {
  ApiErrorBody,
  BatchDto,
  ConfigResponse,
  ImageDto,
  PaginatedResponse,
  UploadResponse,
} from '@photo-validator/shared';

/** Empty in dev (Vite proxies /api); set VITE_API_URL for a separately hosted API. */
export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { Accept: 'application/json', ...(init?.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as T | ApiErrorBody | null;
  if (!res.ok) {
    const err = (body as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'HTTP_ERROR',
      err?.message ?? res.statusText,
      err?.details,
    );
  }
  return body as T;
}

export const api = {
  getConfig: () => request<ConfigResponse>('/api/config'),

  createBatch: () => request<BatchDto>('/api/batches', { method: 'POST' }),
  getBatch: (id: string) => request<BatchDto>(`/api/batches/${id}`),
  listImages: (batchId: string, cursor?: string) =>
    request<PaginatedResponse<ImageDto>>(
      `/api/batches/${batchId}/images?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    ),

  getImage: (id: string) => request<ImageDto>(`/api/images/${id}`),
  deleteImage: (id: string) => request<void>(`/api/images/${id}`, { method: 'DELETE' }),
  retryImage: (id: string) => request<ImageDto>(`/api/images/${id}/retry`, { method: 'POST' }),

  eventsUrl: (batchId: string) => `${API_BASE}/api/batches/${batchId}/events`,

  /**
   * Multipart upload with progress. Uses XMLHttpRequest because fetch has no upload
   * progress events.
   */
  uploadFiles(
    batchId: string,
    files: File[],
    onProgress: (fraction: number) => void,
    signal?: AbortSignal,
  ): Promise<UploadResponse> {
    return new Promise((resolve, reject) => {
      const form = new FormData();
      for (const f of files) form.append('files', f, f.name);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_BASE}/api/batches/${batchId}/images`);
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.responseType = 'json';

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(e.loaded / e.total);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(xhr.response as UploadResponse);
        } else {
          const err = (xhr.response as ApiErrorBody | null)?.error;
          reject(
            new ApiError(
              xhr.status,
              err?.code ?? 'HTTP_ERROR',
              err?.message ?? 'Upload failed',
              err?.details,
            ),
          );
        }
      };
      xhr.onerror = () => reject(new ApiError(0, 'NETWORK_ERROR', 'Network error during upload'));
      xhr.onabort = () => reject(new ApiError(0, 'ABORTED', 'Upload cancelled'));
      signal?.addEventListener('abort', () => xhr.abort(), { once: true });

      xhr.send(form);
    });
  },
};
