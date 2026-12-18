import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع في عرض التطبيق',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('MEMI ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#080910] text-slate-100 flex items-center justify-center p-6"
        >
          <div className="max-w-md w-full rounded-3xl border border-white/12 bg-[#101220] p-7 text-center space-y-4 shadow-2xl">
            <h1 className="font-display text-xl font-extrabold text-white">
              حدث خطأ غير متوقع
            </h1>
            <p className="text-xs text-slate-300 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-violet-600 px-6 text-xs font-extrabold text-white hover:bg-violet-500 transition-colors"
            >
              إعادة تحميل المنصة
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
