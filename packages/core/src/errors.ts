export type ImportErrorCode =
  | 'invalid-payload'
  | 'not-pdf'
  | 'too-large'
  | 'hash-mismatch'
  | 'file-unreadable'
  | 'duplicate'
  | 'receiver-unavailable'
  | 'internal';

/** Errors carry a code and a message meant for logs; never document content. */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  constructor(code: ImportErrorCode, message: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
  }
}
