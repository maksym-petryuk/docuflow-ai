import type { Extraction, Format } from '../server/schema';
export type User = {
  id: string;
  email: string;
  name: string;
  language: 'eng' | 'ukr' | 'eng+ukr';
  theme: 'light' | 'dark' | 'system';
  export_format: Format;
};
export type Status = 'QUEUED' | 'PROCESSING' | 'NEEDS_REVIEW' | 'REVIEWED' | 'FAILED';
export type Doc = {
  id: string;
  name: string;
  type: Extraction['type'];
  mime: string;
  status: Status;
  method: string | null;
  confidence: number | null;
  created_at: string;
  total: number | null;
  currency: string | null;
  version: number;
  error: string | null;
};
export type Detail = Doc & {
  fields: Extraction['fields'] | null;
  items: Extraction['items'];
  initial: Extraction | null;
  pages: { page: number; raw_text: string; method: string; confidence: number | null }[];
};
export type Stats = {
  total: number;
  processed: number;
  pending: number;
  failed: number;
  recent: Doc[];
  distribution: { type: string; count: number }[];
  trend: { day: string; count: number }[];
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, options: RequestInit = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: {
      'X-Docuflow-Request': '1',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(response.status, error?.error ?? 'Request failed. Try again.');
  }
  if (response.status === 204 || response.headers.get('Content-Length') === '0')
    return undefined as T;
  return (await response.json()) as T;
}
export function upload(files: File[], onProgress: (percent: number) => void) {
  return new Promise<{ id: string; name: string }[]>((resolve, reject) => {
    const body = new FormData();
    files.forEach((file) => body.append('files', file));
    const request = new XMLHttpRequest();
    request.open('POST', '/api/documents');
    request.responseType = 'json';
    request.setRequestHeader('X-Docuflow-Request', '1');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () =>
      request.status === 202
        ? resolve(request.response)
        : reject(new Error(request.response?.error ?? 'Upload failed.'));
    request.onerror = () => reject(new Error('The network interrupted the upload.'));
    request.send(body);
  });
}
export async function downloadExport(ids: string[], format: Format) {
  const response = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Docuflow-Request': '1' },
    body: JSON.stringify({ ids, format }),
  });
  if (!response.ok)
    throw new Error((await response.json().catch(() => null))?.error ?? 'Export failed.');
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'docuflow-export.' + format;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const active = (status: Status) => status === 'QUEUED' || status === 'PROCESSING';
export const dateLabel = (date: string) =>
  new Date(date).toLocaleDateString('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
export const statusLabel: Record<Status, string> = {
  QUEUED: 'Queued',
  PROCESSING: 'Processing',
  NEEDS_REVIEW: 'Needs review',
  REVIEWED: 'Reviewed',
  FAILED: 'Failed',
};
export const docTypes = ['Invoice', 'Receipt', 'Delivery Note', 'Other Document'] as const;
export const exportFormats = ['csv', 'xlsx', 'json'] as const;
