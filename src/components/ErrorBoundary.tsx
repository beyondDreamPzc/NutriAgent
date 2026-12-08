import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || '页面渲染出现意外异常',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('NutriAgent UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] p-6">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-white p-6 text-center shadow-xs space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-base font-bold text-[var(--text-primary)]">页面遇到了一点小问题</h1>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>刷新页面恢复</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
