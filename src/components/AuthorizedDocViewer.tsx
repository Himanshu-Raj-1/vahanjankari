import React, { useEffect, useState } from 'react';
import { Download, Eye, FileText, Loader2, X } from 'lucide-react';
import { fetchAuthorizedPartnerDocBlobUrl } from '../lib/apiClient';

interface AuthorizedDocCardProps {
  label: string;
  docUrl: string;
  fileName?: string;
}

export function AuthorizedDocCard({ label, docUrl, fileName }: AuthorizedDocCardProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ blobUrl: string; contentType: string } | null>(null);

  useEffect(() => {
    return () => {
      if (preview?.blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(preview.blobUrl);
      }
    };
  }, [preview]);

  async function handleOpen() {
    if (!docUrl) return;
    setLoading(true);
    setError('');
    try {
      const loaded = await fetchAuthorizedPartnerDocBlobUrl(docUrl);
      setPreview(loaded);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load document.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDownload() {
    if (!docUrl) return;
    setLoading(true);
    setError('');
    try {
      const loaded = preview || (await fetchAuthorizedPartnerDocBlobUrl(docUrl));
      const link = document.createElement('a');
      link.href = loaded.blobUrl;
      link.download = fileName || 'partner-document';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (!preview && loaded.blobUrl.startsWith('blob:')) {
        setTimeout(() => URL.revokeObjectURL(loaded.blobUrl), 1500);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setLoading(false);
    }
  }

  if (!docUrl) {
    return (
      <div className="rounded-lg border border-dashed border-[#E2E8F0] dark:border-slate-700 p-3 text-xs text-[#64748B] dark:text-slate-400">
        {label}: Not uploaded
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/60 p-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#142B4A]/10 dark:bg-[#2563EB]/20 text-[#142B4A] dark:text-blue-300">
            <FileText className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#172033] dark:text-slate-100">{label}</p>
            <p className="truncate text-xs text-[#64748B] dark:text-slate-400">
              {fileName || 'Uploaded Document'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleOpen}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-[#142B4A] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
            Preview
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-md bg-[#142B4A] dark:bg-[#2563EB] px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </button>
        </div>
      </div>

      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}

      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 px-4 py-3">
              <div>
                <h4 className="text-sm font-bold text-[#172033] dark:text-slate-100">{label}</h4>
                <p className="text-xs text-[#64748B] dark:text-slate-400">{fileName}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-md p-1.5 text-[#64748B] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close document preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#F8FAFC] dark:bg-slate-950 p-4 flex items-center justify-center">
              {preview.contentType === 'application/pdf' ? (
                <iframe
                  src={preview.blobUrl}
                  title={label}
                  className="h-[72vh] w-full rounded-lg border border-[#E2E8F0] dark:border-slate-800 bg-white"
                />
              ) : (
                <img
                  src={preview.blobUrl}
                  alt={label}
                  className="max-h-[72vh] max-w-full rounded-lg object-contain border border-[#E2E8F0] dark:border-slate-800"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
