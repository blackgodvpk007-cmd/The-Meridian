import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Info,
  KeyRound,
  LogOut,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  ANALYTICS_TAG_SNIPPET,
  DEFAULT_GA4_MEASUREMENT_ID,
  DEFAULT_GA4_STREAM_ID,
  DEFAULT_GTM_CONTAINER_ID,
  sendAnalyticsPing,
  type PingVerificationResult,
} from '../lib/analytics';
import type { Article } from '../types/news';
import { CATEGORY_LABEL_MAP } from '../utils/newsLogic';
import {
  aggregateCategoryViews,
  DATE_RANGE_PRESETS,
  formatDisplayIsoRange,
  formatEngagementTime,
  formatGa4DateLabel,
  formatGrowthPercent,
  formatInteger,
  matchArticleByPagePath,
  resolveDateRange,
  type DateRangePreset,
} from '../utils/analyticsLogic';
import {
  BarTrendChart,
  DualLineChart,
  HorizontalDistributionChart,
} from './AnalyticsCharts';

interface AnalyticsDashboardPageProps {
  articles: Article[];
  onOpenArticle: (article: Article) => void;
  onNavigateHome: () => void;
}

interface AuthStatus {
  configured: boolean;
  needsSetup: boolean;
  authenticated: boolean;
  usesEnvKey: boolean;
}

interface Ga4ConfigStatus {
  measurementId: string;
  measurementIdConfigured: boolean;
  streamId?: string;
  streamIdConfigured?: boolean;
  gtmContainerId?: string;
  gtmContainerIdConfigured?: boolean;
  propertyIdConfigured: boolean;
  serviceAccountConfigured: boolean;
  missing: string[];
}

interface MetricSummary {
  totalUsers: number;
  newUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
  userEngagementDuration: number;
  avgEngagementTimeSeconds: number;
  returningUsers: number | null;
}

interface GrowthMetricCard {
  label: string;
  periodLabel: string;
  currentUsers: number;
  previousUsers: number;
  userGrowthPercent: number | null;
  currentPageViews: number;
  previousPageViews: number;
  pageViewGrowthPercent: number | null;
}

interface DailyPoint {
  date: string;
  totalUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
}

interface MonthlyPoint {
  yearMonth: string;
  totalUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
}

interface TopPageRow {
  pagePath: string;
  pageTitle: string;
  pageViews: number;
  previousPageViews: number;
  activeUsers: number;
  avgEngagementTimeSeconds: number;
  growthPercent: number | null;
}

interface TrafficSourceRow {
  channel: string;
  sessions: number;
  previousSessions: number;
  totalUsers: number;
  sharePercent: number;
  growthPercent: number | null;
}

interface DistributionRow {
  label: string;
  users: number;
  sessions?: number;
  pageViews?: number;
  sharePercent: number;
}

interface CityRow {
  city: string;
  country: string;
  users: number;
  activeUsers: number;
}

interface AnalyticsReportPayload {
  configured: boolean;
  configStatus: Ga4ConfigStatus;
  range: {
    preset: DateRangePreset;
    label: string;
    startDate: string;
    endDate: string;
    compareStart: string;
    compareEnd: string;
    dayCount: number;
  };
  lastUpdated: string;
  cached: boolean;
  hasData: boolean;
  kpis: {
    current: MetricSummary;
    previous: MetricSummary;
    growth: {
      totalUsers: number | null;
      newUsers: number | null;
      activeUsers: number | null;
      screenPageViews: number | null;
      sessions: number | null;
      avgEngagementTimeSeconds: number | null;
      returningUsers: number | null;
    };
  };
  daily: {
    current: DailyPoint[];
    previous: DailyPoint[];
  };
  monthly: MonthlyPoint[];
  topPages: TopPageRow[];
  trafficSources: TrafficSourceRow[];
  countries: DistributionRow[];
  cities: CityRow[];
  devices: DistributionRow[];
  browsers: DistributionRow[];
  growthReport: {
    daily: GrowthMetricCard;
    weekly: GrowthMetricCard;
    monthly: GrowthMetricCard;
  };
}

type TrendMetricKey = 'totalUsers' | 'activeUsers' | 'screenPageViews' | 'sessions';
type ArticleSortKey = 'pageViews' | 'activeUsers' | 'avgEngagementTimeSeconds' | 'growthPercent';

const TREND_METRIC_LABELS: Record<TrendMetricKey, string> = {
  totalUsers: 'Total Users',
  activeUsers: 'Active Users',
  screenPageViews: 'Page Views',
  sessions: 'Sessions',
};

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDaysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

function GrowthBadge({ value, muted = false }: { value: number | null; muted?: boolean }) {
  if (muted) {
    return (
      <span className="inline-flex items-center font-mono text-[11px] font-medium tabular-nums text-[#5C3A41]">
        —
      </span>
    );
  }
  const formatted = formatGrowthPercent(value);
  if (value === null) {
    return (
      <span className="inline-flex items-center font-mono text-[11px] font-medium tabular-nums text-[#5C3A41]">
        {formatted}
      </span>
    );
  }
  if (value > 0) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#1A5D3B]">
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        {formatted}
      </span>
    );
  }
  if (value < 0) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#9B1C2E]">
        <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
        {formatted}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center font-mono text-[11px] font-medium tabular-nums text-[#5C3A41]">
      0.0%
    </span>
  );
}

function formatUpdatedTimestamp(iso: string | null): string {
  if (!iso) return 'Not loaded yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function DeviceIcon({ label }: { label: string }) {
  const lower = label.toLowerCase();
  if (lower.includes('mobile')) return <Smartphone className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />;
  if (lower.includes('tablet')) return <Tablet className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />;
  return <Monitor className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />;
}

export function AnalyticsDashboardPage({
  articles,
  onOpenArticle,
  onNavigateHome,
}: AnalyticsDashboardPageProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  // Reuse the exact in-memory Bearer token model from /publish-news (never localStorage / sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customStart, setCustomStart] = useState<string>(() => getDaysAgoIso(29));
  const [customEnd, setCustomEnd] = useState<string>(() => getTodayIso());
  const [useCustomCompare, setUseCustomCompare] = useState(false);
  const [compareStart, setCompareStart] = useState<string>(() => getDaysAgoIso(59));
  const [compareEnd, setCompareEnd] = useState<string>(() => getDaysAgoIso(30));

  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('totalUsers');
  const [sortBy, setSortBy] = useState<ArticleSortKey>('pageViews');
  const [sortDesc, setSortDesc] = useState(true);

  const [report, setReport] = useState<AnalyticsReportPayload | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [lastPingResult, setLastPingResult] = useState<PingVerificationResult | null>(null);
  const [pinging, setPinging] = useState(false);

  const handleTestPing = () => {
    setPinging(true);
    try {
      const res = sendAnalyticsPing('analytics_test_ping');
      setLastPingResult(res);
    } finally {
      setTimeout(() => setPinging(false), 300);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(ANALYTICS_TAG_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      setCopiedSnippet(false);
    }
  };

  const activeRangePreview = useMemo(
    () =>
      resolveDateRange(preset, {
        startDate: preset === 'custom' ? customStart : null,
        endDate: preset === 'custom' ? customEnd : null,
        compareStart: useCustomCompare ? compareStart : null,
        compareEnd: useCustomCompare ? compareEnd : null,
      }),
    [preset, customStart, customEnd, useCustomCompare, compareStart, compareEnd],
  );

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/publish/status');
      const data = (await res.json()) as AuthStatus;
      setAuthStatus(data);
    } catch {
      setAuthError('Unable to reach the analytics server.');
    }
  }, []);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Analytics — The Meridian';
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdRobots = !robotsMeta;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    const prevRobots = robotsMeta.content;
    robotsMeta.content = 'noindex, nofollow';

    void loadAuthStatus();

    return () => {
      document.title = prevTitle;
      if (robotsMeta) {
        if (createdRobots) {
          robotsMeta.remove();
        } else {
          robotsMeta.content = prevRobots;
        }
      }
    };
  }, [loadAuthStatus]);

  const fetchReport = useCallback(
    async (tokenOverride?: string | null, forceRefresh = false) => {
      const token = tokenOverride ?? sessionToken;
      if (!token) return;

      const resolved = resolveDateRange(preset, {
        startDate: preset === 'custom' ? customStart : null,
        endDate: preset === 'custom' ? customEnd : null,
        compareStart: useCustomCompare ? compareStart : null,
        compareEnd: useCustomCompare ? compareEnd : null,
      });

      if (resolved.error || !resolved.range) {
        setFilterError(resolved.error || 'Please choose a valid date range.');
        return;
      }

      setFilterError(null);
      setReportError(null);
      setLoadingReport(true);

      const params = new URLSearchParams({ range: preset });
      if (preset === 'custom') {
        params.set('startDate', customStart);
        params.set('endDate', customEnd);
      }
      if (useCustomCompare) {
        params.set('compareStart', compareStart);
        params.set('compareEnd', compareEnd);
      }
      if (forceRefresh) {
        params.set('refresh', '1');
      }

      try {
        const res = await fetch(`/api/analytics/report?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          setSessionToken(null);
          setReport(null);
          setAuthError('Your session expired. Please enter your owner access key again.');
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          setReportError(data?.error || 'Could not load Google Analytics data.');
          return;
        }
        setReport(data as AnalyticsReportPayload);
      } catch {
        setReportError('Unable to reach the analytics API. Please try again.');
      } finally {
        setLoadingReport(false);
      }
    },
    [sessionToken, preset, customStart, customEnd, useCustomCompare, compareStart, compareEnd],
  );

  useEffect(() => {
    if (sessionToken && preset !== 'custom' && !useCustomCompare) {
      void fetchReport(sessionToken, false);
    }
  }, [sessionToken, preset, useCustomCompare, fetchReport]);

  // Trigger initial fetch right after unlock even if a custom range is active
  useEffect(() => {
    if (sessionToken && !report && !loadingReport && !reportError) {
      void fetchReport(sessionToken, false);
    }
  }, [sessionToken, report, loadingReport, reportError, fetchReport]);

  const handleUnlock = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    if (!accessKeyInput.trim()) {
      setAuthError('Please enter your owner access key.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/publish/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey: accessKeyInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid owner access key.');
        return;
      }
      setSessionToken(data.token);
      setAccessKeyInput('');
      setReport(null);
    } catch {
      setAuthError('Could not contact server to verify access key.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLock = async () => {
    if (sessionToken) {
      try {
        await fetch('/api/publish/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${sessionToken}` },
        });
      } catch {
        // Clear local session regardless
      }
    }
    setSessionToken(null);
    setReport(null);
    setReportError(null);
    setAccessKeyInput('');
  };

  const handleApplyCustomFilters = (event: FormEvent) => {
    event.preventDefault();
    void fetchReport(sessionToken, false);
  };

  const handleSortToggle = (key: ArticleSortKey) => {
    if (sortBy === key) {
      setSortDesc((prev) => !prev);
    } else {
      setSortBy(key);
      setSortDesc(true);
    }
  };

  const dailySeriesPoints = useMemo(() => {
    if (!report) return [];
    return report.daily.current.map((point, idx) => ({
      label: formatGa4DateLabel(point.date),
      value: point[trendMetric],
      secondaryValue: report.daily.previous[idx]?.[trendMetric],
    }));
  }, [report, trendMetric]);

  const monthlySeriesPoints = useMemo(() => {
    if (!report) return [];
    return report.monthly.map((point) => ({
      label: formatGa4DateLabel(point.yearMonth),
      value: point[trendMetric],
    }));
  }, [report, trendMetric]);

  const sortedTopPages = useMemo(() => {
    if (!report) return [];
    const list = [...report.topPages];
    list.sort((a, b) => {
      const av = sortBy === 'growthPercent' ? (a.growthPercent ?? -Infinity) : a[sortBy];
      const bv = sortBy === 'growthPercent' ? (b.growthPercent ?? -Infinity) : b[sortBy];
      return sortDesc ? bv - av : av - bv;
    });
    return list;
  }, [report, sortBy, sortDesc]);

  const categoryPerformance = useMemo(() => {
    if (!report) return [];
    return aggregateCategoryViews(report.topPages, articles, CATEGORY_LABEL_MAP);
  }, [report, articles]);

  const isConfigured = Boolean(report?.configured);
  const showValues = Boolean(report?.configured && report?.hasData);

  // Unlock gate (matches PublishNewsPage aesthetic and security model)
  if (!sessionToken) {
    return (
      <div className="min-h-screen bg-[#FFEEDD] text-[#231115]">
        <header className="border-b border-[#66001F]/20 bg-[#FFEEDD]">
          <div className="mx-auto flex max-w-[1320px] items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#66001F] transition-colors hover:text-[#490016]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Return to The Meridian</span>
            </button>
            <span className="font-editorial text-xl font-bold tracking-tight text-[#231115]">
              The Meridian
            </span>
          </div>
        </header>

        <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-16 sm:px-6 sm:py-24">
          <div className="rounded-sm border border-[#66001F]/25 bg-[#FFD8BE]/55 p-7 shadow-sm sm:p-9">
            <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-sm bg-[#66001F] text-[#FFEEDD]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#66001F]">
              Private Owner Portal
            </p>
            <h1 className="mt-1 font-editorial text-3xl font-bold text-[#231115]">
              Website Analytics
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#4F3238]">
              Enter your private owner access key to view traffic reports, audience insights, and
              growth metrics for The Meridian.
            </p>

            {authStatus && !authStatus.configured && (
              <div className="mt-5 rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] p-3.5 text-xs leading-relaxed text-[#4F3238]">
                <strong className="text-[#66001F]">Access key not configured.</strong> Set{' '}
                <code className="font-mono">PUBLISH_ACCESS_KEY</code> in your server or Netlify
                environment variables (or configure it first on the publishing page) to unlock this
                dashboard.
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-sm border border-[#9B1C2E]/40 bg-[#FFEEDD] p-3 text-xs text-[#9B1C2E]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={handleUnlock} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="analytics-access-key"
                  className="mb-1.5 block text-xs font-semibold text-[#231115]"
                >
                  Owner Access Key
                </label>
                <input
                  id="analytics-access-key"
                  type="password"
                  autoComplete="current-password"
                  value={accessKeyInput}
                  onChange={(e) => setAccessKeyInput(e.target.value)}
                  placeholder="Enter your private publishing key"
                  className="h-11 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3.5 text-sm text-[#231115] placeholder:text-[#5C3A41]/55 focus:border-[#66001F] focus:outline-none focus:ring-2 focus:ring-[#66001F]/20"
                  disabled={authBusy}
                />
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-sm bg-[#66001F] px-5 text-sm font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
              >
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
                <span>{authBusy ? 'Verifying…' : 'Unlock Analytics'}</span>
              </button>
            </form>

            <p className="mt-5 text-[11px] leading-relaxed text-[#5C3A41]">
              This route uses the same server-verified key as your publishing studio. Sessions are
              kept strictly in memory and cleared when you lock or close this tab.
            </p>
          </div>
        </main>
      </div>
    );
  }

  const kpiCards = [
    {
      id: 'totalUsers',
      label: 'Total Users',
      value: showValues ? formatInteger(report?.kpis.current.totalUsers) : '—',
      previous: showValues ? formatInteger(report?.kpis.previous.totalUsers) : '—',
      growth: showValues ? report?.kpis.growth.totalUsers ?? null : null,
      hint: 'All unique visitors during the selected period.',
    },
    {
      id: 'newUsers',
      label: 'New Users',
      value: showValues ? formatInteger(report?.kpis.current.newUsers) : '—',
      previous: showValues ? formatInteger(report?.kpis.previous.newUsers) : '—',
      growth: showValues ? report?.kpis.growth.newUsers ?? null : null,
      hint: 'First-time visitors visiting The Meridian.',
    },
    {
      id: 'activeUsers',
      label: 'Active Users',
      value: showValues ? formatInteger(report?.kpis.current.activeUsers) : '—',
      previous: showValues ? formatInteger(report?.kpis.previous.activeUsers) : '—',
      growth: showValues ? report?.kpis.growth.activeUsers ?? null : null,
      hint: 'Users who had an engaged session or first visit.',
    },
    {
      id: 'screenPageViews',
      label: 'Total Page Views',
      value: showValues ? formatInteger(report?.kpis.current.screenPageViews) : '—',
      previous: showValues ? formatInteger(report?.kpis.previous.screenPageViews) : '—',
      growth: showValues ? report?.kpis.growth.screenPageViews ?? null : null,
      hint: 'Total pages and articles viewed (including repeats).',
    },
    {
      id: 'sessions',
      label: 'Total Sessions',
      value: showValues ? formatInteger(report?.kpis.current.sessions) : '—',
      previous: showValues ? formatInteger(report?.kpis.previous.sessions) : '—',
      growth: showValues ? report?.kpis.growth.sessions ?? null : null,
      hint: 'Periods of activity grouped per visitor.',
    },
    {
      id: 'avgEngagementTimeSeconds',
      label: 'Avg Engagement Time',
      value: showValues ? formatEngagementTime(report?.kpis.current.avgEngagementTimeSeconds) : '—',
      previous: showValues
        ? formatEngagementTime(report?.kpis.previous.avgEngagementTimeSeconds)
        : '—',
      growth: showValues ? report?.kpis.growth.avgEngagementTimeSeconds ?? null : null,
      hint: 'Average time active users actively engaged with content.',
    },
    {
      id: 'returningUsers',
      label: 'Returning Users',
      value:
        showValues && report?.kpis.current.returningUsers !== null
          ? formatInteger(report?.kpis.current.returningUsers)
          : '—',
      previous:
        showValues && report?.kpis.previous.returningUsers !== null
          ? formatInteger(report?.kpis.previous.returningUsers)
          : '—',
      growth: showValues ? report?.kpis.growth.returningUsers ?? null : null,
      hint: 'Visitors who had visited in an earlier session.',
    },
  ];

  const activeRangeLabel = report?.range
    ? formatDisplayIsoRange(report.range.startDate, report.range.endDate)
    : activeRangePreview.range
      ? formatDisplayIsoRange(activeRangePreview.range.startDate, activeRangePreview.range.endDate)
      : 'Select dates';

  const compareRangeLabel = report?.range
    ? formatDisplayIsoRange(report.range.compareStart, report.range.compareEnd)
    : activeRangePreview.range
      ? formatDisplayIsoRange(
          activeRangePreview.range.compareStart,
          activeRangePreview.range.compareEnd,
        )
      : '—';

  return (
    <div className="min-h-screen bg-[#FFEEDD] text-[#231115]">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#66001F]/20 bg-[#FFEEDD]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#66001F]/30 px-3 text-xs font-semibold text-[#66001F] transition-colors hover:bg-[#FFD8BE]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View Site</span>
            </button>
            <div className="hidden h-5 w-px bg-[#66001F]/20 sm:block" aria-hidden="true" />
            <div>
              <p className="font-editorial text-lg font-bold leading-none text-[#231115] sm:text-xl">
                The Meridian
              </p>
              <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#66001F]">
                Private Analytics Dashboard
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="hidden font-mono text-[11px] text-[#5C3A41] md:inline">
              Updated {formatUpdatedTimestamp(report?.lastUpdated ?? null)}
              {report?.cached ? ' (cached)' : ''}
            </span>
            <button
              type="button"
              onClick={() => void fetchReport(sessionToken, true)}
              disabled={loadingReport}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-[#66001F] px-3.5 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingReport ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{loadingReport ? 'Refreshing…' : 'Refresh Data'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLock()}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#66001F]/30 px-3 text-xs font-semibold text-[#231115] transition-colors hover:bg-[#FFD8BE]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lock</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] space-y-8 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Heading & Date Range Controls */}
        <section
          aria-label="Date range filters"
          className="border-b border-[#66001F]/25 pb-6"
        >
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <h1 className="font-editorial text-3xl font-bold text-[#231115] sm:text-4xl">
                Audience &amp; Growth Overview
              </h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C3A41]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#231115]">
                  <Calendar className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />
                  Selected: {activeRangeLabel}
                </span>
                <span aria-hidden="true" className="opacity-40">
                  ·
                </span>
                <span>Compared to: {compareRangeLabel}</span>
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {DATE_RANGE_PRESETS.map((item) => {
                const isActive = preset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPreset(item.id)}
                    className={`h-8 rounded-sm px-2.5 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#66001F] text-[#FFEEDD]'
                        : 'border border-[#66001F]/25 bg-[#FFEEDD] text-[#231115] hover:bg-[#FFD8BE]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#231115]">
              <input
                type="checkbox"
                checked={useCustomCompare}
                onChange={(e) => setUseCustomCompare(e.target.checked)}
                className="h-3.5 w-3.5 rounded-sm border-[#66001F]/40 accent-[#66001F]"
              />
              <span>Compare against a custom date range</span>
            </label>
          </div>

          {(preset === 'custom' || useCustomCompare) && (
            <form
              onSubmit={handleApplyCustomFilters}
              className="mt-4 grid grid-cols-1 gap-3 rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/45 p-4 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end"
            >
              {preset === 'custom' && (
                <>
                  <label className="block text-xs font-medium text-[#231115]">
                    <span className="mb-1 block">Start date</span>
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-9 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-2.5 font-mono text-xs text-[#231115]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#231115]">
                    <span className="mb-1 block">End date</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-9 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-2.5 font-mono text-xs text-[#231115]"
                    />
                  </label>
                </>
              )}
              {useCustomCompare && (
                <>
                  <label className="block text-xs font-medium text-[#231115]">
                    <span className="mb-1 block">Compare start</span>
                    <input
                      type="date"
                      value={compareStart}
                      onChange={(e) => setCompareStart(e.target.value)}
                      className="h-9 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-2.5 font-mono text-xs text-[#231115]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#231115]">
                    <span className="mb-1 block">Compare end</span>
                    <input
                      type="date"
                      value={compareEnd}
                      onChange={(e) => setCompareEnd(e.target.value)}
                      className="h-9 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-2.5 font-mono text-xs text-[#231115]"
                    />
                  </label>
                </>
              )}
              <button
                type="submit"
                disabled={loadingReport}
                className="h-9 rounded-sm bg-[#66001F] px-4 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
              >
                Apply Dates
              </button>
            </form>
          )}

          {filterError && (
            <p role="alert" className="mt-3 text-xs font-medium text-[#9B1C2E]">
              {filterError}
            </p>
          )}
        </section>

        {/* Configuration / Error / Empty Status Notices (never show fake numbers) */}
        {reportError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-sm border border-[#9B1C2E]/40 bg-[#FFD8BE]/55 p-4 text-sm text-[#9B1C2E]"
          >
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Google Analytics data unavailable</p>
              <p className="mt-0.5 text-xs text-[#4F3238]">{reportError}</p>
            </div>
          </div>
        )}

        {/* Live Tagging Verification Bar (real public IDs — zero synthetic report data) */}
        <section
          aria-label="Tracking tag status"
          className="rounded-sm border border-[#66001F]/25 bg-[#FFD8BE]/45 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#1A5D3B]">
                <Activity className="h-4 w-4" aria-hidden="true" />
                Live tracking tag active
              </span>
              <span className="font-mono text-[11px] text-[#231115]">
                GA4:{' '}
                <strong>{report?.configStatus.measurementId || DEFAULT_GA4_MEASUREMENT_ID}</strong>
              </span>
              <span className="font-mono text-[11px] text-[#231115]">
                Stream: <strong>{report?.configStatus.streamId || DEFAULT_GA4_STREAM_ID}</strong>
              </span>
              <span className="font-mono text-[11px] text-[#231115]">
                GTM: <strong>{report?.configStatus.gtmContainerId || DEFAULT_GTM_CONTAINER_ID}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTestPing}
                disabled={pinging}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-[#66001F] px-3 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{pinging ? 'Sending…' : 'Send Test Ping'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopySnippet()}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-xs font-semibold text-[#231115] transition-colors hover:bg-[#FFD8BE]"
              >
                {copiedSnippet ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#1A5D3B]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Tag Snippet</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {lastPingResult && (
            <p className="mt-2.5 border-t border-[#66001F]/15 pt-2.5 font-mono text-[11px] text-[#1A5D3B]">
              Dispatched event <strong>{lastPingResult.event}</strong> to{' '}
              {lastPingResult.measurementId} (Stream {lastPingResult.streamId}) at{' '}
              {new Date(lastPingResult.timestamp).toLocaleTimeString('en-US')}. Check GA4 Realtime
              or DebugView to confirm receipt.
            </p>
          )}
        </section>

        {report && !report.configured && (
          <section
            aria-label="GA4 reporting credentials required"
            className="rounded-sm border-2 border-[#66001F]/35 bg-[#FFD8BE]/65 p-6"
          >
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#66001F]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="font-editorial text-xl font-bold text-[#231115]">
                  Add GA4 Reporting Credentials to Load Historical Metrics
                </h2>
                <p className="mt-1 text-sm text-[#4F3238]">
                  Visitor tracking is live on your site with <strong>{report.configStatus.measurementId}</strong>{' '}
                  and GTM <strong>{report.configStatus.gtmContainerId}</strong>. No sample or fake
                  numbers are shown below. Add the two server-side secrets below in Netlify
                  Environment Variables (then redeploy) to load real GA4 reports here.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {[
                    {
                      name: 'GA4_MEASUREMENT_ID',
                      ok: report.configStatus.measurementIdConfigured,
                      desc: `Public web stream active (${report.configStatus.measurementId}).`,
                    },
                    {
                      name: 'GA4_PROPERTY_ID',
                      ok: report.configStatus.propertyIdConfigured,
                      desc: 'Numeric property ID from GA4 Admin → Property Details (NOT the stream ID).',
                    },
                    {
                      name: 'GA4_SERVICE_ACCOUNT_JSON',
                      ok: report.configStatus.serviceAccountConfigured,
                      desc: 'Google Cloud service account JSON with Viewer role on your GA4 property.',
                    },
                  ].map((item) => (
                    <div
                      key={item.name}
                      className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <code className="truncate font-mono text-[11px] font-semibold text-[#231115]">
                          {item.name}
                        </code>
                        <span
                          className={`font-mono text-[10px] font-semibold uppercase ${
                            item.ok ? 'text-[#1A5D3B]' : 'text-[#9B1C2E]'
                          }`}
                        >
                          {item.ok ? 'Set' : 'Missing'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-[#5C3A41]">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {report && report.configured && !report.hasData && !loadingReport && (
          <div className="rounded-sm border border-[#66001F]/25 bg-[#FFD8BE]/45 p-5 text-sm text-[#4F3238]">
            <strong className="text-[#231115]">Connected — awaiting initial traffic data.</strong>{' '}
            Your GA4 property is configured, and no events have been reported for the selected date
            range yet. New GA4 properties typically take 24–48 hours to populate historical reports.
          </div>
        )}

        {/* Section 1: 7 KPI Summary Cards */}
        <section aria-label="Key performance indicators">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="font-editorial text-xl font-bold text-[#231115]">Summary Metrics</h2>
            <span className="text-xs text-[#5C3A41]">
              Change compared to previous equivalent period
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
            {kpiCards.map((card) => (
              <div
                key={card.id}
                title={card.hint}
                className="flex flex-col justify-between rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40 p-4"
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5C3A41]">
                  {card.label}
                </p>
                <p
                  className={`mt-2 font-editorial text-2xl font-bold tabular-nums text-[#231115] ${
                    loadingReport ? 'opacity-50' : ''
                  }`}
                >
                  {card.value}
                </p>
                <div className="mt-2 flex items-center justify-between gap-1 border-t border-[#66001F]/12 pt-2">
                  <GrowthBadge value={card.growth} muted={!showValues} />
                  <span className="truncate font-mono text-[10px] tabular-nums text-[#5C3A41]">
                    prev {card.previous}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Visitor Analytics (Daily Line Chart + Monthly Bar Chart) */}
        <section aria-label="Visitor analytics" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-7">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-xl font-bold text-[#231115]">
                  Daily Visitor Trends
                </h2>
                <p className="text-xs text-[#5C3A41]">
                  Comparing current period with {compareRangeLabel}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(TREND_METRIC_LABELS) as TrendMetricKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTrendMetric(key)}
                    className={`rounded-sm px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      trendMetric === key
                        ? 'bg-[#66001F] text-[#FFEEDD]'
                        : 'border border-[#66001F]/20 text-[#231115] hover:bg-[#FFD8BE]'
                    }`}
                  >
                    {TREND_METRIC_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>
            <DualLineChart
              title={`Daily ${TREND_METRIC_LABELS[trendMetric]}`}
              currentLabel={TREND_METRIC_LABELS[trendMetric]}
              previousLabel="Previous period"
              points={showValues ? dailySeriesPoints : []}
              emptyMessage={
                isConfigured
                  ? 'No daily GA4 data recorded for this date range yet.'
                  : 'Connect Google Analytics 4 to plot daily visitor trends.'
              }
            />
          </div>

          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-5">
            <div className="mb-4">
              <h2 className="font-editorial text-xl font-bold text-[#231115]">
                Monthly Visitor Trends
              </h2>
              <p className="text-xs text-[#5C3A41]">
                Showing {TREND_METRIC_LABELS[trendMetric].toLowerCase()} across recent months
              </p>
            </div>
            <BarTrendChart
              title={`Monthly ${TREND_METRIC_LABELS[trendMetric]}`}
              points={showValues ? monthlySeriesPoints : []}
              emptyMessage={
                isConfigured
                  ? 'No monthly GA4 data available yet.'
                  : 'Connect Google Analytics 4 to plot monthly visitor trends.'
              }
            />
          </div>

          {/* Metric definitions note */}
          <div className="rounded-sm border border-[#66001F]/18 bg-[#FFD8BE]/35 p-4 lg:col-span-12">
            <div className="grid grid-cols-1 gap-3 text-xs text-[#4F3238] sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <strong className="text-[#231115]">Users (Total):</strong> Distinct visitors counted
                across the selected timeframe.
              </div>
              <div>
                <strong className="text-[#231115]">Active Users:</strong> Primary GA4 audience
                metric — visitors with an engaged session or first visit.
              </div>
              <div>
                <strong className="text-[#231115]">Sessions:</strong> Individual reading visits; a
                single user can open multiple sessions.
              </div>
              <div>
                <strong className="text-[#231115]">Page Views:</strong> Total times pages and
                articles loaded, including repeat views.
              </div>
            </div>
          </div>
        </section>

        {/* Section 3: Top Performing Articles */}
        <section
          aria-label="Top performing articles"
          className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-editorial text-xl font-bold text-[#231115]">
                Top Performing Articles &amp; Pages
              </h2>
              <p className="text-xs text-[#5C3A41]">
                Matched to published Meridian reports where URL slugs align. Click any matched title
                to open it.
              </p>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[#5C3A41]">
              {showValues ? `${sortedTopPages.length} pages` : '—'}
            </span>
          </div>

          {!showValues || sortedTopPages.length === 0 ? (
            <div className="flex min-h-[140px] items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFD8BE]/25 px-6 text-center text-sm text-[#5C3A41]">
              {isConfigured
                ? 'No page-level GA4 data recorded for this date range yet.'
                : 'Connect Google Analytics 4 to rank your most-read articles.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-[#66001F]/25 text-[11px] uppercase tracking-[0.06em] text-[#5C3A41]">
                    <th className="py-2.5 pr-4 font-semibold">Article / Page</th>
                    <th className="py-2.5 pr-4 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('pageViews')}
                        className="inline-flex items-center gap-1 hover:text-[#66001F]"
                      >
                        Page Views
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 pr-4 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('activeUsers')}
                        className="inline-flex items-center gap-1 hover:text-[#66001F]"
                      >
                        Active Users
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 pr-4 font-semibold">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('avgEngagementTimeSeconds')}
                        className="inline-flex items-center gap-1 hover:text-[#66001F]"
                      >
                        Avg Engagement
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 font-semibold text-right">
                      <button
                        type="button"
                        onClick={() => handleSortToggle('growthPercent')}
                        className="inline-flex items-center gap-1 hover:text-[#66001F]"
                      >
                        Trend
                        <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#66001F]/12">
                  {sortedTopPages.map((page) => {
                    const matched = matchArticleByPagePath(page.pagePath, articles);
                    return (
                      <tr key={`${page.pagePath}-${page.pageTitle}`} className="hover:bg-[#FFD8BE]/35">
                        <td className="py-3 pr-4">
                          {matched ? (
                            <button
                              type="button"
                              onClick={() => onOpenArticle(matched)}
                              className="group inline-flex items-center gap-1.5 text-left font-medium text-[#231115] transition-colors hover:text-[#66001F]"
                            >
                              <span className="line-clamp-1">{matched.title}</span>
                              <ExternalLink
                                className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100"
                                aria-hidden="true"
                              />
                            </button>
                          ) : (
                            <span className="font-medium text-[#231115]">{page.pageTitle}</span>
                          )}
                          <p className="mt-0.5 font-mono text-[10px] text-[#5C3A41]">
                            {page.pagePath}
                            {matched ? ` · ${CATEGORY_LABEL_MAP[matched.category] || matched.category}` : ''}
                          </p>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#231115]">
                          {formatInteger(page.pageViews)}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#231115]">
                          {formatInteger(page.activeUsers)}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-[#5C3A41]">
                          {formatEngagementTime(page.avgEngagementTimeSeconds)}
                        </td>
                        <td className="py-3 text-right">
                          <GrowthBadge value={page.growthPercent} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Section 4: Traffic Sources */}
        <section
          aria-label="Traffic sources"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-5">
            <h2 className="font-editorial text-xl font-bold text-[#231115]">Traffic Sources</h2>
            <p className="mb-4 text-xs text-[#5C3A41]">
              Share of sessions across acquisition channels
            </p>
            <HorizontalDistributionChart
              items={
                showValues
                  ? report!.trafficSources.map((s) => ({
                      label: s.channel,
                      value: s.sessions,
                      sharePercent: s.sharePercent,
                    }))
                  : []
              }
              emptyMessage={
                isConfigured
                  ? 'No acquisition channel data recorded yet.'
                  : 'Connect Google Analytics 4 to inspect traffic sources.'
              }
            />
          </div>

          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-7">
            <h2 className="font-editorial text-xl font-bold text-[#231115]">
              Channel Performance &amp; Growth
            </h2>
            <p className="mb-4 text-xs text-[#5C3A41]">
              Organic Search, Direct, Social, Referral, and Campaign sessions
            </p>
            {!showValues || report!.trafficSources.length === 0 ? (
              <div className="flex min-h-[140px] items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFD8BE]/25 px-4 text-center text-sm text-[#5C3A41]">
                {isConfigured
                  ? 'No source breakdown available for this range.'
                  : 'Data unavailable until GA4 is connected.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-[#66001F]/25 text-[11px] uppercase tracking-[0.06em] text-[#5C3A41]">
                      <th className="py-2 pr-3 font-semibold">Channel</th>
                      <th className="py-2 pr-3 font-semibold">Sessions</th>
                      <th className="py-2 pr-3 font-semibold">Users</th>
                      <th className="py-2 pr-3 font-semibold">Share</th>
                      <th className="py-2 text-right font-semibold">Growth</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#66001F]/12">
                    {report!.trafficSources.map((src) => (
                      <tr key={src.channel} className="hover:bg-[#FFD8BE]/35">
                        <td className="py-2.5 pr-3 font-medium text-[#231115]">{src.channel}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[#231115]">
                          {formatInteger(src.sessions)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[#5C3A41]">
                          {formatInteger(src.totalUsers)}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[#5C3A41]">
                          {src.sharePercent.toFixed(1)}%
                        </td>
                        <td className="py-2.5 text-right">
                          <GrowthBadge value={src.growthPercent} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Section 5: Geographic & Device Analytics */}
        <section
          aria-label="Audience geography and devices"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          {/* Countries */}
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-6">
            <div className="mb-4 flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
              <h2 className="font-editorial text-xl font-bold text-[#231115]">
                Readers by Country
              </h2>
            </div>
            <HorizontalDistributionChart
              items={
                showValues
                  ? report!.countries.slice(0, 8).map((c) => ({
                      label: c.label,
                      value: c.users,
                      sharePercent: c.sharePercent,
                      meta:
                        typeof c.pageViews === 'number'
                          ? `${formatInteger(c.pageViews)} views`
                          : undefined,
                    }))
                  : []
              }
              emptyMessage={
                isConfigured
                  ? 'No country-level traffic data yet.'
                  : 'Connect Google Analytics 4 to view geographic distribution.'
              }
            />
          </div>

          {/* Cities */}
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-6">
            <div className="mb-4 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
              <h2 className="font-editorial text-xl font-bold text-[#231115]">Top Cities</h2>
            </div>
            {!showValues || report!.cities.length === 0 ? (
              <div className="flex min-h-[120px] items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFD8BE]/25 px-4 py-6 text-center text-sm text-[#5C3A41]">
                {isConfigured
                  ? 'No city-level data available (privacy thresholds may hide low-volume cities).'
                  : 'Data unavailable until GA4 is connected.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-[#66001F]/25 text-[11px] uppercase tracking-[0.06em] text-[#5C3A41]">
                      <th className="py-2 pr-3 font-semibold">City</th>
                      <th className="py-2 pr-3 font-semibold">Country</th>
                      <th className="py-2 text-right font-semibold">Users</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#66001F]/12">
                    {report!.cities.map((row, idx) => (
                      <tr key={`${row.city}-${row.country}-${idx}`}>
                        <td className="py-2 pr-3 font-medium text-[#231115]">{row.city}</td>
                        <td className="py-2 pr-3 text-[#5C3A41]">{row.country}</td>
                        <td className="py-2 text-right font-mono tabular-nums text-[#231115]">
                          {formatInteger(row.users)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Devices */}
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-6">
            <h2 className="font-editorial text-xl font-bold text-[#231115]">Device Breakdown</h2>
            <p className="mb-4 text-xs text-[#5C3A41]">Mobile, desktop, and tablet readership</p>
            {!showValues || report!.devices.length === 0 ? (
              <div className="flex min-h-[120px] items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFD8BE]/25 px-4 py-6 text-center text-sm text-[#5C3A41]">
                {isConfigured
                  ? 'No device data recorded yet.'
                  : 'Connect Google Analytics 4 to inspect device usage.'}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {report!.devices.slice(0, 3).map((d) => (
                    <div
                      key={d.label}
                      className="rounded-sm border border-[#66001F]/18 bg-[#FFD8BE]/35 p-3"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold capitalize text-[#231115]">
                        <DeviceIcon label={d.label} />
                        <span>{d.label}</span>
                      </div>
                      <p className="mt-1.5 font-editorial text-2xl font-bold tabular-nums text-[#231115]">
                        {d.sharePercent.toFixed(1)}%
                      </p>
                      <p className="font-mono text-[10px] tabular-nums text-[#5C3A41]">
                        {formatInteger(d.users)} users
                      </p>
                    </div>
                  ))}
                </div>
                <HorizontalDistributionChart
                  items={report!.devices.map((d) => ({
                    label: d.label.charAt(0).toUpperCase() + d.label.slice(1),
                    value: d.users,
                    sharePercent: d.sharePercent,
                  }))}
                />
              </div>
            )}
          </div>

          {/* Browsers */}
          <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-5 lg:col-span-6">
            <h2 className="font-editorial text-xl font-bold text-[#231115]">Browsers</h2>
            <p className="mb-4 text-xs text-[#5C3A41]">Most common browsers used by readers</p>
            <HorizontalDistributionChart
              items={
                showValues
                  ? report!.browsers.map((b) => ({
                      label: b.label,
                      value: b.users,
                      sharePercent: b.sharePercent,
                    }))
                  : []
              }
              emptyMessage={
                isConfigured
                  ? 'No browser data recorded yet.'
                  : 'Data unavailable until GA4 is connected.'
              }
            />
          </div>
        </section>

        {/* Section 6: Website Growth Report */}
        <section
          aria-label="Website growth report"
          className="rounded-sm border border-[#66001F]/25 bg-[#FFD8BE]/45 p-5 sm:p-6"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[#66001F]/20 pb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-[#66001F]" aria-hidden="true" />
              <h2 className="font-editorial text-2xl font-bold text-[#231115]">
                Website Growth Report
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#5C3A41]">
              Formula: ((Current − Previous) ÷ Previous) × 100 · Shows N/A when previous is 0
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              report?.growthReport.daily ?? {
                label: 'Daily growth',
                periodLabel: 'Selected end date vs. day before',
                currentUsers: 0,
                previousUsers: 0,
                userGrowthPercent: null,
                currentPageViews: 0,
                previousPageViews: 0,
                pageViewGrowthPercent: null,
              },
              report?.growthReport.weekly ?? {
                label: 'Weekly growth',
                periodLabel: '7 days vs. previous 7 days',
                currentUsers: 0,
                previousUsers: 0,
                userGrowthPercent: null,
                currentPageViews: 0,
                previousPageViews: 0,
                pageViewGrowthPercent: null,
              },
              report?.growthReport.monthly ?? {
                label: 'Monthly growth',
                periodLabel: '30 days vs. previous 30 days',
                currentUsers: 0,
                previousUsers: 0,
                userGrowthPercent: null,
                currentPageViews: 0,
                previousPageViews: 0,
                pageViewGrowthPercent: null,
              },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[#66001F]">
                  {card.label}
                </p>
                <p className="mt-0.5 text-[11px] text-[#5C3A41]">{card.periodLabel}</p>

                <div className="mt-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-[#66001F]/12 pb-2">
                    <span className="text-[#5C3A41]">Users</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold tabular-nums text-[#231115]">
                        {showValues ? formatInteger(card.currentUsers) : '—'}
                      </span>
                      <GrowthBadge value={card.userGrowthPercent} muted={!showValues} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5C3A41]">Page Views</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold tabular-nums text-[#231115]">
                        {showValues ? formatInteger(card.currentPageViews) : '—'}
                      </span>
                      <GrowthBadge value={card.pageViewGrowthPercent} muted={!showValues} />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-4">
              <h3 className="font-editorial text-lg font-bold text-[#231115]">
                Most Popular Content Categories
              </h3>
              <p className="mb-3 text-xs text-[#5C3A41]">
                Aggregated from matched article URLs across The Meridian desks
              </p>
              {!showValues || categoryPerformance.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5C3A41]">
                  {isConfigured
                    ? 'No matched article category traffic recorded for this period yet.'
                    : 'Category rankings appear once GA4 reports article views.'}
                </p>
              ) : (
                <ul className="divide-y divide-[#66001F]/12 text-xs">
                  {categoryPerformance.map((cat) => (
                    <li
                      key={cat.categoryCode}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <span className="font-semibold text-[#231115]">{cat.categoryLabel}</span>
                        <span className="ml-2 text-[11px] text-[#5C3A41]">
                          {cat.articleCount} {cat.articleCount === 1 ? 'article' : 'articles'}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[#231115]">
                        {formatInteger(cat.pageViews)} views
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-sm border border-[#66001F]/20 bg-[#FFEEDD] p-4">
              <h3 className="font-editorial text-lg font-bold text-[#231115]">
                Traffic Source Growth
              </h3>
              <p className="mb-3 text-xs text-[#5C3A41]">
                Session change per acquisition channel vs. previous period
              </p>
              {!showValues || report!.trafficSources.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5C3A41]">
                  {isConfigured
                    ? 'No traffic source growth data available for this period yet.'
                    : 'Source growth appears once GA4 is connected.'}
                </p>
              ) : (
                <ul className="divide-y divide-[#66001F]/12 text-xs">
                  {report!.trafficSources.slice(0, 6).map((src) => (
                    <li
                      key={src.channel}
                      className="flex items-center justify-between gap-2 py-2.5"
                    >
                      <span className="font-semibold text-[#231115]">{src.channel}</span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums text-[#5C3A41]">
                          {formatInteger(src.sessions)} sessions
                        </span>
                        <GrowthBadge value={src.growthPercent} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
