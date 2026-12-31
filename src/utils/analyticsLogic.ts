export type DateRangePreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | '90d'
  | 'this_month'
  | 'previous_month'
  | 'custom';

export interface DateRangePresetMeta {
  id: DateRangePreset;
  label: string;
}

export const DATE_RANGE_PRESETS: DateRangePresetMeta[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'this_month', label: 'This month' },
  { id: 'previous_month', label: 'Previous month' },
  { id: 'custom', label: 'Custom range' },
];

export interface ResolvedDateRange {
  preset: DateRangePreset;
  label: string;
  startDate: string;
  endDate: string;
  compareStart: string;
  compareEnd: string;
  dayCount: number;
}

export interface ResolveDateRangeOptions {
  startDate?: string | null;
  endDate?: string | null;
  compareStart?: string | null;
  compareEnd?: string | null;
  now?: Date;
}

export interface MinimalArticleRef {
  id: string;
  slug: string;
  title: string;
  category: string;
}

export interface CategoryAggregateInput {
  pagePath: string;
  pageViews: number;
  activeUsers: number;
}

export interface CategoryPerformanceRow {
  categoryCode: string;
  categoryLabel: string;
  pageViews: number;
  activeUsers: number;
  articleCount: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const GA4_ID_RE = /^G-[A-Z0-9]{4,20}$/i;
const MAX_RANGE_DAYS = 730;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidIsoDate(raw: string | null | undefined): raw is string {
  if (!raw || !ISO_DATE_RE.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === raw;
}

export function toIsoUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00Z`).getTime();
  return toIsoUtcDate(new Date(base + deltaDays * DAY_MS));
}

export function diffDaysInclusive(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  return Math.floor((end - start) / DAY_MS) + 1;
}

export function normalizePreset(raw: string | null | undefined): DateRangePreset {
  const allowed = new Set<string>(DATE_RANGE_PRESETS.map((p) => p.id));
  if (raw && allowed.has(raw)) {
    return raw as DateRangePreset;
  }
  return '30d';
}

export function resolveDateRange(
  presetInput: string | null | undefined,
  options: ResolveDateRangeOptions = {},
): { range: ResolvedDateRange | null; error: string | null } {
  const preset = normalizePreset(presetInput);
  const now = options.now ?? new Date();
  const todayUtc = toIsoUtcDate(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
  );

  let startDate: string;
  let endDate: string;
  let label: string;

  switch (preset) {
    case 'today':
      startDate = todayUtc;
      endDate = todayUtc;
      label = 'Today';
      break;
    case 'yesterday': {
      const y = shiftIsoDate(todayUtc, -1);
      startDate = y;
      endDate = y;
      label = 'Yesterday';
      break;
    }
    case '7d':
      endDate = todayUtc;
      startDate = shiftIsoDate(todayUtc, -6);
      label = 'Last 7 days';
      break;
    case '30d':
      endDate = todayUtc;
      startDate = shiftIsoDate(todayUtc, -29);
      label = 'Last 30 days';
      break;
    case '90d':
      endDate = todayUtc;
      startDate = shiftIsoDate(todayUtc, -89);
      label = 'Last 90 days';
      break;
    case 'this_month': {
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      startDate = toIsoUtcDate(monthStart);
      endDate = todayUtc;
      label = 'This month';
      break;
    }
    case 'previous_month': {
      const prevEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
      const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
      startDate = toIsoUtcDate(prevStart);
      endDate = toIsoUtcDate(prevEnd);
      label = 'Previous month';
      break;
    }
    case 'custom': {
      if (!isValidIsoDate(options.startDate) || !isValidIsoDate(options.endDate)) {
        return { range: null, error: 'Please select valid start and end dates (YYYY-MM-DD).' };
      }
      startDate = options.startDate;
      endDate = options.endDate;
      label = `${startDate} to ${endDate}`;
      break;
    }
  }

  if (startDate > endDate) {
    return { range: null, error: 'Start date must be on or before end date.' };
  }

  const dayCount = diffDaysInclusive(startDate, endDate);
  if (dayCount > MAX_RANGE_DAYS) {
    return { range: null, error: `Date range cannot exceed ${MAX_RANGE_DAYS} days.` };
  }

  let compareStart = shiftIsoDate(startDate, -dayCount);
  let compareEnd = shiftIsoDate(startDate, -1);

  if (options.compareStart || options.compareEnd) {
    if (!isValidIsoDate(options.compareStart) || !isValidIsoDate(options.compareEnd)) {
      return { range: null, error: 'Comparison dates must both be valid YYYY-MM-DD values.' };
    }
    if (options.compareStart > options.compareEnd) {
      return { range: null, error: 'Comparison start date must be on or before end date.' };
    }
    if (diffDaysInclusive(options.compareStart, options.compareEnd) > MAX_RANGE_DAYS) {
      return { range: null, error: `Comparison range cannot exceed ${MAX_RANGE_DAYS} days.` };
    }
    compareStart = options.compareStart;
    compareEnd = options.compareEnd;
  }

  return {
    range: {
      preset,
      label,
      startDate,
      endDate,
      compareStart,
      compareEnd,
      dayCount,
    },
    error: null,
  };
}

/**
 * Computes percentage growth vs previous period.
 * Returns null when previous is 0 (or negative/invalid) so callers display "N/A".
 */
export function calculateGrowthPercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null;
  }
  return ((current - previous) / previous) * 100;
}

export function formatGrowthPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return 'N/A';
  }
  const rounded = Math.round(value * 10) / 10;
  if (rounded > 0) return `+${rounded.toFixed(1)}%`;
  if (rounded < 0) return `${rounded.toFixed(1)}%`;
  return '0.0%';
}

export function formatEngagementTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.round(seconds);
  if (total < 60) {
    return `${total}s`;
  }
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return Math.round(value).toLocaleString('en-US');
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(value));
}

export function formatGa4DateLabel(rawDate: string): string {
  if (/^\d{8}$/.test(rawDate)) {
    const year = Number(rawDate.slice(0, 4));
    const month = Number(rawDate.slice(4, 6)) - 1;
    const day = Number(rawDate.slice(6, 8));
    const d = new Date(Date.UTC(year, month, day));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    }
  }
  if (/^\d{6}$/.test(rawDate)) {
    const year = Number(rawDate.slice(0, 4));
    const month = Number(rawDate.slice(4, 6)) - 1;
    const d = new Date(Date.UTC(year, month, 1));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
    }
  }
  if (isValidIsoDate(rawDate)) {
    const d = new Date(`${rawDate}T00:00:00Z`);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  return rawDate;
}

export function formatDisplayIsoRange(startDate: string, endDate: string): string {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return `${startDate} – ${endDate}`;
  }
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  const opts: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  };
  if (startDate === endDate) {
    return s.toLocaleDateString('en-US', opts);
  }
  return `${s.toLocaleDateString('en-US', opts)} – ${e.toLocaleDateString('en-US', opts)}`;
}

export function isValidGa4MeasurementId(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!GA4_ID_RE.test(trimmed)) return false;
  const suffix = trimmed.slice(2).toUpperCase();
  // Reject obvious documentation placeholders like G-XXXXXXXXXX or G-0000000000
  if (/^X+$/.test(suffix) || /^0+$/.test(suffix)) return false;
  return true;
}

export function isPrivateAnalyticsPath(rawPathname: string): boolean {
  const path = (rawPathname || '/').split('?')[0].split('#')[0];
  const normalized = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path || '/';
  return (
    normalized === '/publish-news' ||
    normalized.endsWith('/publish-news') ||
    normalized === '/analytics' ||
    normalized.endsWith('/analytics')
  );
}

export function shouldTrackPageView(
  nextKey: string,
  lastKey: string | null,
  rawPathname: string,
): boolean {
  if (!nextKey || isPrivateAnalyticsPath(rawPathname)) {
    return false;
  }
  return nextKey !== lastKey;
}

export function extractArticleSlugFromPagePath(pagePath: string): string | null {
  const cleanPath = (pagePath || '').split('?')[0].split('#')[0];
  const idx = cleanPath.indexOf('/article/');
  if (idx === -1) return null;
  const rest = cleanPath.slice(idx + '/article/'.length);
  const slugPart = rest.split('/')[0];
  if (!slugPart) return null;
  try {
    return decodeURIComponent(slugPart);
  } catch {
    return slugPart;
  }
}

export function matchArticleByPagePath<T extends MinimalArticleRef>(
  pagePath: string,
  articles: T[],
): T | null {
  const slug = extractArticleSlugFromPagePath(pagePath);
  if (!slug) return null;
  return articles.find((article) => article.slug === slug) ?? null;
}

export function aggregateCategoryViews(
  pages: CategoryAggregateInput[],
  articles: MinimalArticleRef[],
  categoryLabels: Record<string, string>,
): CategoryPerformanceRow[] {
  const totals = new Map<string, { pageViews: number; activeUsers: number; slugs: Set<string> }>();

  for (const page of pages) {
    const matched = matchArticleByPagePath(page.pagePath, articles);
    if (!matched) continue;
    const existing = totals.get(matched.category) ?? {
      pageViews: 0,
      activeUsers: 0,
      slugs: new Set<string>(),
    };
    existing.pageViews += Number.isFinite(page.pageViews) ? page.pageViews : 0;
    existing.activeUsers += Number.isFinite(page.activeUsers) ? page.activeUsers : 0;
    existing.slugs.add(matched.slug);
    totals.set(matched.category, existing);
  }

  return Array.from(totals.entries())
    .map(([categoryCode, stats]) => ({
      categoryCode,
      categoryLabel: categoryLabels[categoryCode] || categoryCode,
      pageViews: stats.pageViews,
      activeUsers: stats.activeUsers,
      articleCount: stats.slugs.size,
    }))
    .sort((a, b) => b.pageViews - a.pageViews);
}
