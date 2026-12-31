import { isValidGa4MeasurementId, shouldTrackPageView } from '../utils/analyticsLogic';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let activeMeasurementId: string | null = null;
let initPromise: Promise<string | null> | null = null;
let scriptInjected = false;
let lastTrackedKey: string | null = null;

function injectGtagScript(measurementId: string): void {
  if (scriptInjected || typeof document === 'undefined') return;
  scriptInjected = true;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag(...args: unknown[]) {
    window.dataLayer?.push(args);
  };

  window.gtag('js', new Date());
  // Disable automatic initial page_view so SPA route changes never double-count
  window.gtag('config', measurementId, {
    send_page_view: false,
    anonymize_ip: true,
  });

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  script.setAttribute('data-meridian-ga4', 'true');
  document.head.appendChild(script);
}

export function initAnalytics(): Promise<string | null> {
  if (typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    const buildTimeId = (import.meta.env.VITE_GA4_MEASUREMENT_ID || '').trim();
    if (isValidGa4MeasurementId(buildTimeId)) {
      activeMeasurementId = buildTimeId;
      injectGtagScript(activeMeasurementId);
      return activeMeasurementId;
    }

    try {
      const res = await fetch('/api/analytics/config');
      if (!res.ok) return null;
      const data = (await res.json()) as { measurementId?: unknown };
      const remoteId = typeof data.measurementId === 'string' ? data.measurementId.trim() : '';
      if (isValidGa4MeasurementId(remoteId)) {
        activeMeasurementId = remoteId;
        injectGtagScript(activeMeasurementId);
        return activeMeasurementId;
      }
    } catch {
      // Fail quietly when analytics config endpoint is unavailable
    }

    return null;
  })();

  return initPromise;
}

export function trackPageView(pathname: string, title?: string): void {
  if (typeof window === 'undefined') return;
  const pageKey = pathname.split('#')[0] || '/';
  if (!shouldTrackPageView(pageKey, lastTrackedKey, pageKey)) {
    return;
  }

  lastTrackedKey = pageKey;

  const sendEvent = (measurementId: string | null) => {
    if (!measurementId || typeof window.gtag !== 'function') return;
    window.gtag('event', 'page_view', {
      page_path: pageKey,
      page_title: title || document.title,
      page_location: `${window.location.origin}${pageKey}`,
      send_to: measurementId,
    });
  };

  if (activeMeasurementId) {
    sendEvent(activeMeasurementId);
  } else if (initPromise) {
    void initPromise.then(sendEvent);
  }
}

export function trackCategoryView(categoryLabel: string): void {
  if (typeof window === 'undefined' || !activeMeasurementId || typeof window.gtag !== 'function') {
    return;
  }
  window.gtag('event', 'view_category', {
    category_name: categoryLabel,
    send_to: activeMeasurementId,
  });
}
