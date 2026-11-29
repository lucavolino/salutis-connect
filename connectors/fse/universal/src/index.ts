import type { PathPayload } from '@salutis-connect/core';

/** The fields of chrome.downloads.DownloadItem that Universal Import uses. */
export interface DownloadItemLike {
  id: number;
  filename: string;
  mime?: string;
  state?: string;
  incognito?: boolean;
  byExtensionId?: string;
  finalUrl?: string;
  url?: string;
}

/**
 * Whether to offer "Import into Salutis?" for a finished download.
 * The extension never reads the file: it only passes its path to the desktop app.
 */
export function shouldOffer(item: DownloadItemLike, ownExtensionId?: string): boolean {
  if (item.state !== 'complete') return false;
  if (item.incognito) return false; // incognito downloads are the user's business, not ours
  if (ownExtensionId && item.byExtensionId === ownExtensionId) return false;
  const isPdfName = /\.pdf$/i.test(item.filename);
  const isPdfMime = item.mime === 'application/pdf';
  return isPdfName || (isPdfMime && !/\.[a-z0-9]{2,5}$/i.test(item.filename));
}

/** Builds the payload; the Inbox reads and verifies the file. No URL is passed on. */
export function toPathPayload(item: DownloadItemLike): PathPayload {
  const name = item.filename.split(/[\\/]/).pop() || 'documento.pdf';
  return {
    kind: 'path',
    source: 'universal',
    fileName: name,
    mimeType: 'application/pdf',
    path: item.filename,
  };
}
