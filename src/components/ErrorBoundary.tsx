import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  isChunkError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, isChunkError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let displayMsg = error.message || 'An unexpected application error occurred.';
    const isChunkError =
      displayMsg.includes('Failed to fetch dynamically imported module') ||
      displayMsg.includes('Importing a module script failed') ||
      displayMsg.includes('Loading chunk');
    if (isChunkError) {
      displayMsg =
        'A fresh version of VahanJankari was just loaded on the server. Click Reload Page to continue seamlessly.';
    } else {
      try {
        const parsed = JSON.parse(displayMsg);
        if (parsed?.error) {
          displayMsg = `Data permission or connection issue (${parsed.operationType || 'operation'}): ${parsed.error}`;
        }
      } catch {
        // Plain error string
      }
    }
    return { hasError: true, isChunkError, message: displayMsg };
  }

  componentDidCatch(error: Error) {
    console.error('Portal ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
            <div className="w-11 h-11 rounded-lg bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-navy-900 dark:text-white mb-2">
              {this.state.isChunkError ? 'Page update available' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  try {
                    sessionStorage.removeItem('vj_chunk_reload_path');
                  } catch {
                    // Ignore storage error
                  }
                  window.location.reload();
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-navy-900 dark:bg-sky-600 hover:bg-navy-800 dark:hover:bg-sky-500 rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Reload Page
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, isChunkError: false, message: '' });
                  window.location.href = '/';
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                Return to Home
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
