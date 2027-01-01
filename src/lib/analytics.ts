import { isValidGa4MeasurementId, shouldTrackPageView } from '../utils/analyticsLogic';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export const DEFAULT_GA4_MEASUREMENT_ID = 'G-8PY9823RK2';
export const DEFAULT_GA4_STREAM_ID = '16663563536';
export const DEFAULT_GTM_CONTAINER_ID = 'GTM-PP2M383X';

export const ANALYTICS_TAG_SNIPPET = `<!-- Google Analytics 4 -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${DEFAULT_GA4_MEASUREMENT_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${DEFAULT_GA4_MEASUREMENT_ID}', { send_page_view: false, anonymize_ip: true });
</script>
<!-- Google Tag Manager -->
<script>
  (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
  new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
  j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
  'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
  })(window,document,'script','dataLayer','${DEFAULT_GTM_CONTAINER_ID}');
</script>`;

let activeMeasurementId: string = DEFAULT_GA4_MEASUREMENT_ID;
let activeStreamId: string = DEFAULT_GA4_STREAM_ID;
let activeGtmContainerId: string = DEFAULT_GTM_CONTAINER_ID;
let initPromise: Promise<string | null> | null = null;
let scriptInjected = false;
let lastTrackedKey: string | null = null;

function ensureTrackingReady(measurementId: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer?.push(args);
    };
  }

  // Never double-inject gtag.js if index.html already loaded it
  const hasGtagScript = Boolean(
    document.querySelector('script[src*="googletagmanager.com/gtag/js"]'),
  );
  if (!hasGtagScript && !scriptInjected) {
    scriptInjected = true;
    window.gtag('js', new Date());
    window.gtag('config', measurementId, {
      send_page_view: false,
      anonymize_ip: true,
    });

    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.setAttribute('data-meridian-ga4', measurementId);
    document.head.appendChild(script);
  }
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
    }

    try {
      const res = await fetch('/api/analytics/config');
      if (res.ok) {
        const data = (await res.json()) as {
          measurementId?: unknown;
          streamId?: unknown;
          gtmContainerId?: unknown;
        };
        const remoteId = typeof data.measurementId === 'string' ? data.measurementId.trim() : '';
        if (isValidGa4MeasurementId(remoteId)) {
          activeMeasurementId = remoteId;
        }
        if (typeof data.streamId === 'string' && /^\d+$/.test(data.streamId.trim())) {
          activeStreamId = data.streamId.trim();
        }
        if (
          typeof data.gtmContainerId === 'string' &&
          /^GTM-[A-Z0-9]+$/i.test(data.gtmContainerId.trim())
        ) {
          activeGtmContainerId = data.gtmContainerId.trim().toUpperCase();
        }
      }
    } catch {
      // Keep public defaults when config endpoint is unreachable
    }

    ensureTrackingReady(activeMeasurementId);
    return activeMeasurementId;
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
    const targetId = measurementId || activeMeasurementId;
    if (!targetId) return;
    const pageTitle = title || document.title;
    const pageLocation = `${window.location.origin}${pageKey}`;

    if (typeof window.gtag === 'function') {
      window.gtag('event', 'page_view', {
        page_path: pageKey,
        page_title: pageTitle,
        page_location: pageLocation,
        send_to: targetId,
      });
    }

    // Distinct custom event name prevents accidental double-counting if GTM also listens on dataLayer
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'meridian_page_view',
      page_path: pageKey,
      page_title: pageTitle,
      page_location: pageLocation,
      measurement_id: targetId,
      stream_id: activeStreamId,
      gtm_id: activeGtmContainerId,
    });
  };

  if (initPromise) {
    void initPromise.then(sendEvent);
  } else {
    sendEvent(activeMeasurementId);
  }
}

export function trackCategoryView(categoryLabel: string): void {
  if (typeof window === 'undefined') return;
  if (typeof window.gtag === 'function') {
    window.gtag('event', 'view_category', {
      category_name: categoryLabel,
      send_to: activeMeasurementId,
    });
  }
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: 'meridian_category_view',
    category_name: categoryLabel,
    measurement_id: activeMeasurementId,
    stream_id: activeStreamId,
  });
}

export interface PingVerificationResult {
  success: boolean;
  timestamp: string;
  measurementId: string;
  streamId: string;
  gtmContainerId: string;
  event: string;
}

export function sendAnalyticsPing(eventName = 'analytics_test_ping'): PingVerificationResult {
  const timestamp = new Date().toISOString();
  if (typeof window !== 'undefined') {
    ensureTrackingReady(activeMeasurementId);
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: eventName,
      timestamp,
      stream_id: activeStreamId,
      measurement_id: activeMeasurementId,
      gtm_id: activeGtmContainerId,
      source: 'The Meridian Analytics Dashboard',
    });

    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, {
        event_category: 'Analytics Dashboard',
        event_label: 'Stream Verification Ping',
        send_to: activeMeasurementId,
        timestamp,
      });
    }
  }

  return {
    success: true,
    timestamp,
    measurementId: activeMeasurementId,
    streamId: activeStreamId,
    gtmContainerId: activeGtmContainerId,
    event: eventName,
  };
}
