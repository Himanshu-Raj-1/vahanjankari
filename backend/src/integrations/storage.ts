import crypto from 'crypto';
import { getEnvConfig } from '../config/env.js';
import { getSupabaseAdmin } from '../database/client.js';
import { BadRequestError, ServiceUnavailableError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export type StorageBucketKind = 'rc-reports' | 'dl-reports' | 'partner-documents';

const ALLOWED_PARTNER_MIMES = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['application/pdf', 'pdf'],
]);

const MAX_PARTNER_DOC_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_REPORT_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

export function parseAndValidateBase64DataUrl(
  dataUrl: string,
  fileName: string,
): { buffer: Buffer; mimeType: string; extension: string; safeFileName: string } {
  const match = /^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new BadRequestError('Invalid file payload. Expected a base64-encoded JPG, PNG, or PDF.');
  }

  const rawMime = match[1].toLowerCase();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const extension = ALLOWED_PARTNER_MIMES.get(normalizedMime);
  if (!extension) {
    throw new BadRequestError('Unsupported file type. Only JPG, PNG, and PDF files are allowed.');
  }

  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) {
    throw new BadRequestError('Uploaded file is empty.');
  }
  if (buffer.length > MAX_PARTNER_DOC_BYTES) {
    throw new BadRequestError('File size exceeds the 5 MB limit.');
  }

  // Magic-byte signature check to prevent MIME spoofing
  const isPdf = buffer.subarray(0, 4).toString('ascii') === '%PDF';
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;

  if (
    (normalizedMime === 'application/pdf' && !isPdf) ||
    (normalizedMime === 'image/png' && !isPng) ||
    (normalizedMime === 'image/jpeg' && !isJpeg)
  ) {
    throw new BadRequestError('File content does not match the declared file type.');
  }

  const safeBase = fileName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.+/g, '.')
    .slice(0, 120);

  return {
    buffer,
    mimeType: normalizedMime,
    extension,
    safeFileName: safeBase || `document.${extension}`,
  };
}

export function buildStorageObjectPath(userId: string, prefix: string, extension: string): string {
  const cleanUid = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'user';
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'doc';
  const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  return `${cleanUid}/${cleanPrefix}_${suffix}.${extension}`;
}

export async function uploadPrivateFile(params: {
  bucket: StorageBucketKind;
  objectPath: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ uploaded: boolean; bucket: string; path: string }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new ServiceUnavailableError(
      'Supabase Storage is not configured yet. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      'SUPABASE_STORAGE_NOT_CONFIGURED',
    );
  }

  if (params.buffer.length > MAX_REPORT_PDF_BYTES) {
    throw new BadRequestError('File exceeds maximum allowed storage size.');
  }

  const { error } = await supabase.storage
    .from(params.bucket)
    .upload(params.objectPath, params.buffer, {
      contentType: params.contentType,
      upsert: true,
    });

  if (error) {
    logger.error('Supabase Storage upload failed', {
      bucket: params.bucket,
      message: error.message,
    });
    throw new ServiceUnavailableError(
      'Unable to store file in Supabase Storage right now. Please retry.',
      'SUPABASE_STORAGE_UPLOAD_FAILED',
    );
  }

  return { uploaded: true, bucket: params.bucket, path: params.objectPath };
}

export async function createSignedPrivateUrl(
  bucket: StorageBucketKind,
  objectPath: string,
  expiresInSeconds?: number,
): Promise<string> {
  const cfg = getEnvConfig();
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new ServiceUnavailableError(
      'Supabase Storage is not configured yet.',
      'SUPABASE_STORAGE_NOT_CONFIGURED',
    );
  }

  const ttl = expiresInSeconds ?? cfg.storage.signedUrlTtlSeconds;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(objectPath, ttl);
  if (error || !data?.signedUrl) {
    logger.warn('Failed to create Supabase signed URL', {
      bucket,
      message: error?.message || 'empty_signed_url',
    });
    throw new ServiceUnavailableError('Unable to generate signed download URL.', 'SIGNED_URL_FAILED');
  }
  return data.signedUrl;
}

export async function downloadPrivateFileBuffer(
  bucket: StorageBucketKind,
  objectPath: string,
): Promise<Buffer> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    throw new ServiceUnavailableError(
      'Supabase Storage is not configured yet.',
      'SUPABASE_STORAGE_NOT_CONFIGURED',
    );
  }

  const { data, error } = await supabase.storage.from(bucket).download(objectPath);
  if (error || !data) {
    logger.warn('Failed to download file from Supabase Storage', {
      bucket,
      message: error?.message || 'missing_blob',
    });
    throw new ServiceUnavailableError('Requested file could not be retrieved from storage.');
  }

  const arrBuf = await data.arrayBuffer();
  return Buffer.from(arrBuf);
}
