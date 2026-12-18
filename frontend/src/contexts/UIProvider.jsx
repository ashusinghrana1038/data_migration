import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadingTracker } from '../services/loadingTracker';
import { BouncingLoader } from '../shared/components/BouncingLoader';
import { UIContext } from './UIContext';
import './UIFeedback.css';

export function UIProvider({ children }) {
  const [snackbars, setSnackbars] = useState([]);
  const [manualLoaderCount, setManualLoaderCount] = useState(0);
  const [loaderMessage, setLoaderMessage] = useState('Processing request...');
  const [apiLoaderCount, setApiLoaderCount] = useState(0);
  const [apiLoaderMessage, setApiLoaderMessage] = useState('Loading data...');
  const [scopedLoaderCount, setScopedLoaderCount] = useState(0);
  const nextIdRef = useRef(1);
  const timersRef = useRef(new Map());

  useEffect(() => {
    const unsubscribe = loadingTracker.subscribe((count, message) => {
      setApiLoaderCount(count);
      setApiLoaderMessage(message);
    });
    const handlePageShow = (event) => {
      if (event.persisted) {
        setManualLoaderCount(0);
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    const timers = timersRef.current;
    return () => {
      unsubscribe();
      window.removeEventListener('pageshow', handlePageShow);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const dismissSnackbar = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setSnackbars((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const enqueueSnackbar = useCallback(
    (message, options = {}) => {
      const variant = options.variant || 'info';
      const duration = options.duration ?? 3500;
      const id = nextIdRef.current++;

      setSnackbars((prev) => [...prev.slice(-3), { id, message, variant }]);

      if (duration > 0) {
        const timer = setTimeout(() => {
          dismissSnackbar(id);
        }, duration);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismissSnackbar],
  );

  const showLoader = useCallback((message = 'Processing request...') => {
    setLoaderMessage(message);
    setManualLoaderCount((c) => c + 1);
  }, []);

  const hideLoader = useCallback(() => {
    setManualLoaderCount((c) => Math.max(0, c - 1));
  }, []);

  const withLoader = useCallback(
    async (task, message = 'Processing request...') => {
      showLoader(message);
      try {
        return await task();
      } finally {
        hideLoader();
      }
    },
    [showLoader, hideLoader],
  );

  const registerScopedLoader = useCallback(() => {
    setScopedLoaderCount((c) => c + 1);
    return () => {
      setScopedLoaderCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const isLoading = manualLoaderCount > 0 || apiLoaderCount > 0;
  const visibleLoaderMessage = manualLoaderCount > 0 ? loaderMessage : apiLoaderMessage;

  const value = useMemo(
    () => ({
      enqueueSnackbar,
      dismissSnackbar,
      showLoader,
      hideLoader,
      withLoader,
      registerScopedLoader,
      isLoading,
      loaderMessage: visibleLoaderMessage,
    }),
    [
      enqueueSnackbar,
      dismissSnackbar,
      showLoader,
      hideLoader,
      withLoader,
      registerScopedLoader,
      isLoading,
      visibleLoaderMessage,
    ],
  );

  return (
    <UIContext.Provider value={value}>
      {children}

      {/* Top-right snackbar container */}
      <div className="wp-snackbar-stack" role="region" aria-label="Notifications" aria-live="polite">
        {snackbars.map((item) => (
          <div key={item.id} className={`wp-snackbar wp-snackbar--${item.variant}`} role="status">
            <div className="wp-snackbar__left">
              <span className="wp-snackbar__dot" aria-hidden="true" />
              <span>{item.message}</span>
            </div>
            <button
              type="button"
              className="wp-snackbar__close"
              onClick={() => dismissSnackbar(item.id)}
              aria-label="Close notification"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Full-screen blocking loader when no AppShell content area is active (e.g. login) */}
      {isLoading && scopedLoaderCount === 0 && (
        <div
          className="wp-fullscreen-loader"
          role="dialog"
          aria-modal="true"
          aria-label="Loading"
        >
          <div className="wp-fullscreen-loader__card">
            <BouncingLoader />
            <div className="wp-fullscreen-loader__text">{visibleLoaderMessage}</div>
            <div className="wp-fullscreen-loader__sub">Please wait while the request completes…</div>
          </div>
        </div>
      )}
    </UIContext.Provider>
  );
}
