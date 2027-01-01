import crypto from 'node:crypto';
import {
  calculateGrowthPercent,
  isValidGa4MeasurementId,
  shiftIsoDate,
  type ResolvedDateRange,
} from '../src/utils/analyticsLogic';

const GA4_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const REPORT_CACHE_TTL_MS = 5 * 60 * 1000;
const FORCE_REFRESH_COOLDOWN_MS = 15 * 1000;
const REQUEST_TIMEOUT_MS = 15 * 1000;

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

interface Ga4RunReportResponse {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string }>;
    metricValues?: Array<{ value?: string }>;
  }>;
}

export const DEFAULT_GA4_MEASUREMENT_ID = 'G-8PY9823RK2';
export const DEFAULT_GA4_STREAM_ID = '16663563536';
export const DEFAULT_GTM_CONTAINER_ID = 'GTM-PP2M383X';

export interface Ga4ConfigStatus {
  measurementId: string;
  measurementIdConfigured: boolean;
  streamId: string;
  streamIdConfigured: boolean;
  gtmContainerId: string;
  gtmContainerIdConfigured: boolean;
  propertyIdConfigured: boolean;
  serviceAccountConfigured: boolean;
  missing: string[];
}

export interface MetricSummary {
  totalUsers: number;
  newUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
  userEngagementDuration: number;
  avgEngagementTimeSeconds: number;
  returningUsers: number | null;
}

export interface GrowthMetricCard {
  label: string;
  periodLabel: string;
  currentUsers: number;
  previousUsers: number;
  userGrowthPercent: number | null;
  currentPageViews: number;
  previousPageViews: number;
  pageViewGrowthPercent: number | null;
}

export interface DailyPoint {
  date: string;
  totalUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
}

export interface MonthlyPoint {
  yearMonth: string;
  totalUsers: number;
  activeUsers: number;
  screenPageViews: number;
  sessions: number;
}

export interface TopPageRow {
  pagePath: string;
  pageTitle: string;
  pageViews: number;
  previousPageViews: number;
  activeUsers: number;
  avgEngagementTimeSeconds: number;
  growthPercent: number | null;
}

export interface TrafficSourceRow {
  channel: string;
  sessions: number;
  previousSessions: number;
  totalUsers: number;
  sharePercent: number;
  growthPercent: number | null;
}

export interface DistributionRow {
  label: string;
  users: number;
  sessions?: number;
  pageViews?: number;
  sharePercent: number;
}

export interface CityRow {
  city: string;
  country: string;
  users: number;
  activeUsers: number;
}

export interface AnalyticsReportPayload {
  configured: boolean;
  configStatus: Ga4ConfigStatus;
  range: ResolvedDateRange;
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

let cachedOAuthToken: { token: string; expiresAtMs: number; keyFingerprint: string } | null = null;
const reportCache = new Map<string, { payload: AnalyticsReportPayload; cachedAtMs: number }>();

export function getPublicGa4MeasurementId(): string {
  const raw = (process.env.GA4_MEASUREMENT_ID || process.env.VITE_GA4_MEASUREMENT_ID || '').trim();
  return isValidGa4MeasurementId(raw) ? raw : DEFAULT_GA4_MEASUREMENT_ID;
}

export function getPublicGa4StreamId(): string {
  const raw = (process.env.GA4_STREAM_ID || '').trim();
  return raw && /^\d+$/.test(raw) ? raw : DEFAULT_GA4_STREAM_ID;
}

export function getPublicGtmContainerId(): string {
  const raw = (process.env.GTM_CONTAINER_ID || process.env.VITE_GTM_CONTAINER_ID || '').trim();
  return raw && /^GTM-[A-Z0-9]+$/i.test(raw) ? raw.toUpperCase() : DEFAULT_GTM_CONTAINER_ID;
}

function getPropertyId(): string | null {
  const raw = (process.env.GA4_PROPERTY_ID || '').trim();
  return /^\d+$/.test(raw) ? raw : null;
}

function parseServiceAccount(): ServiceAccountCreds | null {
  const raw = (process.env.GA4_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function getGa4ConfigStatus(): Ga4ConfigStatus {
  const measurementId = getPublicGa4MeasurementId();
  const streamId = getPublicGa4StreamId();
  const gtmContainerId = getPublicGtmContainerId();
  const propertyId = getPropertyId();
  const serviceAccount = parseServiceAccount();
  const missing: string[] = [];

  if (!propertyId) missing.push('GA4_PROPERTY_ID');
  if (!serviceAccount) missing.push('GA4_SERVICE_ACCOUNT_JSON');

  return {
    measurementId,
    measurementIdConfigured: Boolean(measurementId),
    streamId,
    streamIdConfigured: Boolean(streamId),
    gtmContainerId,
    gtmContainerIdConfigured: Boolean(gtmContainerId),
    propertyIdConfigured: Boolean(propertyId),
    serviceAccountConfigured: Boolean(serviceAccount),
    missing,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function getAccessToken(creds: ServiceAccountCreds): Promise<string> {
  const keyFingerprint = crypto
    .createHash('sha256')
    .update(`${creds.client_email}:${creds.private_key.slice(0, 64)}`)
    .digest('hex');

  if (
    cachedOAuthToken &&
    cachedOAuthToken.keyFingerprint === keyFingerprint &&
    cachedOAuthToken.expiresAtMs > Date.now() + 60_000
  ) {
    return cachedOAuthToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: GA4_SCOPE,
      aud: GA4_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await fetchWithTimeout(GA4_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Ga4ServiceError(
      res.status === 429 ? 429 : 502,
      'Google OAuth authentication failed for the GA4 service account. Verify GA4_SERVICE_ACCOUNT_JSON.',
    );
  }

  const tokenData = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Ga4ServiceError(502, 'Google OAuth did not return an access token.');
  }

  cachedOAuthToken = {
    token: tokenData.access_token,
    expiresAtMs: Date.now() + Math.max(300, Number(tokenData.expires_in) || 3600) * 1000,
    keyFingerprint,
  };

  return cachedOAuthToken.token;
}

export class Ga4ServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function runReport(
  propertyId: string,
  accessToken: string,
  payload: Record<string, unknown>,
): Promise<Ga4RunReportResponse> {
  const endpoint = `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`;
  const res = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    if (res.status === 429) {
      throw new Ga4ServiceError(429, 'GA4 API rate limit reached. Please wait a moment and retry.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new Ga4ServiceError(
        502,
        'GA4 access denied. Add the service account email as a Viewer on your GA4 property.',
      );
    }
    throw new Ga4ServiceError(502, 'Google Analytics Data API returned an error.');
  }

  return (await res.json()) as Ga4RunReportResponse;
}

function num(value: string | undefined): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function str(value: string | undefined, fallback = '(not set)'): string {
  const trimmed = (value ?? '').trim();
  return trimmed || fallback;
}

function parseSummaryRow(
  resp: Ga4RunReportResponse,
  returningUsers: number | null,
): MetricSummary {
  const row = resp.rows?.[0]?.metricValues ?? [];
  const totalUsers = num(row[0]?.value);
  const newUsers = num(row[1]?.value);
  const activeUsers = num(row[2]?.value);
  const screenPageViews = num(row[3]?.value);
  const sessions = num(row[4]?.value);
  const userEngagementDuration = num(row[5]?.value);
  const avgEngagementTimeSeconds = activeUsers > 0 ? userEngagementDuration / activeUsers : 0;

  return {
    totalUsers,
    newUsers,
    activeUsers,
    screenPageViews,
    sessions,
    userEngagementDuration,
    avgEngagementTimeSeconds,
    returningUsers,
  };
}

function extractReturningUsers(resp: Ga4RunReportResponse): number | null {
  const rows = resp.rows ?? [];
  if (rows.length === 0) return null;
  let found = false;
  let total = 0;
  for (const row of rows) {
    const label = String(row.dimensionValues?.[0]?.value ?? '').toLowerCase();
    if (label === 'returning') {
      found = true;
      total += num(row.metricValues?.[0]?.value);
    }
  }
  return found ? total : 0;
}

export function createEmptySummary(): MetricSummary {
  return {
    totalUsers: 0,
    newUsers: 0,
    activeUsers: 0,
    screenPageViews: 0,
    sessions: 0,
    userEngagementDuration: 0,
    avgEngagementTimeSeconds: 0,
    returningUsers: null,
  };
}

function buildGrowthCard(
  label: string,
  periodLabel: string,
  currentResp: Ga4RunReportResponse,
  previousResp: Ga4RunReportResponse,
): GrowthMetricCard {
  const cur = parseSummaryRow(currentResp, null);
  const prev = parseSummaryRow(previousResp, null);
  return {
    label,
    periodLabel,
    currentUsers: cur.totalUsers,
    previousUsers: prev.totalUsers,
    userGrowthPercent: calculateGrowthPercent(cur.totalUsers, prev.totalUsers),
    currentPageViews: cur.screenPageViews,
    previousPageViews: prev.screenPageViews,
    pageViewGrowthPercent: calculateGrowthPercent(cur.screenPageViews, prev.screenPageViews),
  };
}

export function buildUnconfiguredPayload(range: ResolvedDateRange): AnalyticsReportPayload {
  const empty = createEmptySummary();
  const emptyGrowth = (label: string, periodLabel: string): GrowthMetricCard => ({
    label,
    periodLabel,
    currentUsers: 0,
    previousUsers: 0,
    userGrowthPercent: null,
    currentPageViews: 0,
    previousPageViews: 0,
    pageViewGrowthPercent: null,
  });

  return {
    configured: false,
    configStatus: getGa4ConfigStatus(),
    range,
    lastUpdated: new Date().toISOString(),
    cached: false,
    hasData: false,
    kpis: {
      current: empty,
      previous: empty,
      growth: {
        totalUsers: null,
        newUsers: null,
        activeUsers: null,
        screenPageViews: null,
        sessions: null,
        avgEngagementTimeSeconds: null,
        returningUsers: null,
      },
    },
    daily: { current: [], previous: [] },
    monthly: [],
    topPages: [],
    trafficSources: [],
    countries: [],
    cities: [],
    devices: [],
    browsers: [],
    growthReport: {
      daily: emptyGrowth('Daily growth', 'Selected end date vs. day before'),
      weekly: emptyGrowth('Weekly growth', '7 days vs. previous 7 days'),
      monthly: emptyGrowth('Monthly growth', '30 days vs. previous 30 days'),
    },
  };
}

export async function fetchAnalyticsReport(
  range: ResolvedDateRange,
  forceRefresh = false,
): Promise<AnalyticsReportPayload> {
  const configStatus = getGa4ConfigStatus();
  const propertyId = getPropertyId();
  const creds = parseServiceAccount();

  if (!propertyId || !creds) {
    return buildUnconfiguredPayload(range);
  }

  const cacheKey = `${propertyId}|${range.startDate}|${range.endDate}|${range.compareStart}|${range.compareEnd}`;
  const cachedEntry = reportCache.get(cacheKey);
  if (cachedEntry) {
    const ageMs = Date.now() - cachedEntry.cachedAtMs;
    if ((!forceRefresh && ageMs < REPORT_CACHE_TTL_MS) || (forceRefresh && ageMs < FORCE_REFRESH_COOLDOWN_MS)) {
      return { ...cachedEntry.payload, cached: true };
    }
  }

  const accessToken = await getAccessToken(creds);
  const currentRange = [{ startDate: range.startDate, endDate: range.endDate }];
  const compareRange = [{ startDate: range.compareStart, endDate: range.compareEnd }];
  const summaryMetrics = [
    { name: 'totalUsers' },
    { name: 'newUsers' },
    { name: 'activeUsers' },
    { name: 'screenPageViews' },
    { name: 'sessions' },
    { name: 'userEngagementDuration' },
  ];

  // Monthly trend always spans 12 months ending at range.endDate
  const monthlyStart = shiftIsoDate(range.endDate, -364);

  // Growth windows anchored to range.endDate
  const prevDay = shiftIsoDate(range.endDate, -1);
  const weekStart = shiftIsoDate(range.endDate, -6);
  const prevWeekStart = shiftIsoDate(range.endDate, -13);
  const prevWeekEnd = shiftIsoDate(range.endDate, -7);
  const month30Start = shiftIsoDate(range.endDate, -29);
  const prevMonth30Start = shiftIsoDate(range.endDate, -59);
  const prevMonth30End = shiftIsoDate(range.endDate, -30);

  const [
    curSummaryResp,
    prevSummaryResp,
    curNewRetResp,
    prevNewRetResp,
    curDailyResp,
    prevDailyResp,
    monthlyResp,
    curPagesResp,
    prevPagesResp,
    curSourcesResp,
    prevSourcesResp,
    countriesResp,
    citiesResp,
    devicesResp,
    browsersResp,
    gDailyCur,
    gDailyPrev,
    gWeeklyCur,
    gWeeklyPrev,
    gMonthlyCur,
    gMonthlyPrev,
  ] = await Promise.all([
    runReport(propertyId, accessToken, { dateRanges: currentRange, metrics: summaryMetrics }),
    runReport(propertyId, accessToken, { dateRanges: compareRange, metrics: summaryMetrics }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'newVsReturning' }],
      metrics: [{ name: 'totalUsers' }],
    }),
    runReport(propertyId, accessToken, {
      dateRanges: compareRange,
      dimensions: [{ name: 'newVsReturning' }],
      metrics: [{ name: 'totalUsers' }],
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'totalUsers' },
        { name: 'activeUsers' },
        { name: 'screenPageViews' },
        { name: 'sessions' },
      ],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
    }),
    runReport(propertyId, accessToken, {
      dateRanges: compareRange,
      dimensions: [{ name: 'date' }],
      metrics: [
        { name: 'totalUsers' },
        { name: 'activeUsers' },
        { name: 'screenPageViews' },
        { name: 'sessions' },
      ],
      orderBys: [{ dimension: { dimensionName: 'date' } }],
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: monthlyStart, endDate: range.endDate }],
      dimensions: [{ name: 'yearMonth' }],
      metrics: [
        { name: 'totalUsers' },
        { name: 'activeUsers' },
        { name: 'screenPageViews' },
        { name: 'sessions' },
      ],
      orderBys: [{ dimension: { dimensionName: 'yearMonth' } }],
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'pagePath' }, { name: 'pageTitle' }],
      metrics: [
        { name: 'screenPageViews' },
        { name: 'activeUsers' },
        { name: 'userEngagementDuration' },
      ],
      orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
      limit: 25,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: compareRange,
      dimensions: [{ name: 'pagePath' }],
      metrics: [{ name: 'screenPageViews' }],
      limit: 50,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'sessionDefaultChannelGroup' }],
      metrics: [{ name: 'sessions' }, { name: 'totalUsers' }],
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
      limit: 12,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: compareRange,
      dimensions: [{ name: 'sessionDefaultChannelGroup' }],
      metrics: [{ name: 'sessions' }],
      limit: 20,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'country' }],
      metrics: [{ name: 'totalUsers' }, { name: 'activeUsers' }, { name: 'screenPageViews' }],
      orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }],
      limit: 12,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'city' }, { name: 'country' }],
      metrics: [{ name: 'totalUsers' }, { name: 'activeUsers' }],
      orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }],
      limit: 10,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'deviceCategory' }],
      metrics: [{ name: 'totalUsers' }, { name: 'sessions' }],
      orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }],
      limit: 6,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: currentRange,
      dimensions: [{ name: 'browser' }],
      metrics: [{ name: 'totalUsers' }, { name: 'sessions' }],
      orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }],
      limit: 8,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: range.endDate, endDate: range.endDate }],
      metrics: summaryMetrics,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: prevDay, endDate: prevDay }],
      metrics: summaryMetrics,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: weekStart, endDate: range.endDate }],
      metrics: summaryMetrics,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: prevWeekStart, endDate: prevWeekEnd }],
      metrics: summaryMetrics,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: month30Start, endDate: range.endDate }],
      metrics: summaryMetrics,
    }),
    runReport(propertyId, accessToken, {
      dateRanges: [{ startDate: prevMonth30Start, endDate: prevMonth30End }],
      metrics: summaryMetrics,
    }),
  ]);

  const currentSummary = parseSummaryRow(curSummaryResp, extractReturningUsers(curNewRetResp));
  const previousSummary = parseSummaryRow(prevSummaryResp, extractReturningUsers(prevNewRetResp));

  const parseDaily = (resp: Ga4RunReportResponse): DailyPoint[] =>
    (resp.rows ?? []).map((row) => ({
      date: str(row.dimensionValues?.[0]?.value, ''),
      totalUsers: num(row.metricValues?.[0]?.value),
      activeUsers: num(row.metricValues?.[1]?.value),
      screenPageViews: num(row.metricValues?.[2]?.value),
      sessions: num(row.metricValues?.[3]?.value),
    }));

  const monthly: MonthlyPoint[] = (monthlyResp.rows ?? []).map((row) => ({
    yearMonth: str(row.dimensionValues?.[0]?.value, ''),
    totalUsers: num(row.metricValues?.[0]?.value),
    activeUsers: num(row.metricValues?.[1]?.value),
    screenPageViews: num(row.metricValues?.[2]?.value),
    sessions: num(row.metricValues?.[3]?.value),
  }));

  const prevPageViewsMap = new Map<string, number>();
  for (const row of prevPagesResp.rows ?? []) {
    const p = str(row.dimensionValues?.[0]?.value, '/');
    prevPageViewsMap.set(p, (prevPageViewsMap.get(p) ?? 0) + num(row.metricValues?.[0]?.value));
  }

  const topPages: TopPageRow[] = (curPagesResp.rows ?? []).map((row) => {
    const pagePath = str(row.dimensionValues?.[0]?.value, '/');
    const pageTitle = str(row.dimensionValues?.[1]?.value, pagePath);
    const pageViews = num(row.metricValues?.[0]?.value);
    const activeUsers = num(row.metricValues?.[1]?.value);
    const engDur = num(row.metricValues?.[2]?.value);
    const previousPageViews = prevPageViewsMap.get(pagePath) ?? 0;
    return {
      pagePath,
      pageTitle,
      pageViews,
      previousPageViews,
      activeUsers,
      avgEngagementTimeSeconds: activeUsers > 0 ? engDur / activeUsers : 0,
      growthPercent: calculateGrowthPercent(pageViews, previousPageViews),
    };
  });

  const prevSourceSessionsMap = new Map<string, number>();
  for (const row of prevSourcesResp.rows ?? []) {
    const channel = str(row.dimensionValues?.[0]?.value, 'Unassigned');
    prevSourceSessionsMap.set(channel, num(row.metricValues?.[0]?.value));
  }

  const rawSources = (curSourcesResp.rows ?? []).map((row) => ({
    channel: str(row.dimensionValues?.[0]?.value, 'Unassigned'),
    sessions: num(row.metricValues?.[0]?.value),
    totalUsers: num(row.metricValues?.[1]?.value),
  }));
  const totalSessionsSum = rawSources.reduce((acc, s) => acc + s.sessions, 0);
  const trafficSources: TrafficSourceRow[] = rawSources.map((s) => {
    const previousSessions = prevSourceSessionsMap.get(s.channel) ?? 0;
    return {
      channel: s.channel,
      sessions: s.sessions,
      previousSessions,
      totalUsers: s.totalUsers,
      sharePercent: totalSessionsSum > 0 ? (s.sessions / totalSessionsSum) * 100 : 0,
      growthPercent: calculateGrowthPercent(s.sessions, previousSessions),
    };
  });

  const toDistribution = (
    resp: Ga4RunReportResponse,
    includePageViews = false,
  ): DistributionRow[] => {
    const rows = (resp.rows ?? []).map((row) => ({
      label: str(row.dimensionValues?.[0]?.value, '(not set)'),
      users: num(row.metricValues?.[0]?.value),
      sessions: includePageViews ? undefined : num(row.metricValues?.[1]?.value),
      pageViews: includePageViews ? num(row.metricValues?.[2]?.value) : undefined,
    }));
    const sum = rows.reduce((acc, r) => acc + r.users, 0);
    return rows.map((r) => ({
      ...r,
      sharePercent: sum > 0 ? (r.users / sum) * 100 : 0,
    }));
  };

  const cities: CityRow[] = (citiesResp.rows ?? []).map((row) => ({
    city: str(row.dimensionValues?.[0]?.value, '(not set)'),
    country: str(row.dimensionValues?.[1]?.value, '(not set)'),
    users: num(row.metricValues?.[0]?.value),
    activeUsers: num(row.metricValues?.[1]?.value),
  }));

  const hasData =
    currentSummary.totalUsers > 0 ||
    currentSummary.screenPageViews > 0 ||
    currentSummary.sessions > 0 ||
    monthly.length > 0;

  const payload: AnalyticsReportPayload = {
    configured: true,
    configStatus,
    range,
    lastUpdated: new Date().toISOString(),
    cached: false,
    hasData,
    kpis: {
      current: currentSummary,
      previous: previousSummary,
      growth: {
        totalUsers: calculateGrowthPercent(currentSummary.totalUsers, previousSummary.totalUsers),
        newUsers: calculateGrowthPercent(currentSummary.newUsers, previousSummary.newUsers),
        activeUsers: calculateGrowthPercent(currentSummary.activeUsers, previousSummary.activeUsers),
        screenPageViews: calculateGrowthPercent(
          currentSummary.screenPageViews,
          previousSummary.screenPageViews,
        ),
        sessions: calculateGrowthPercent(currentSummary.sessions, previousSummary.sessions),
        avgEngagementTimeSeconds: calculateGrowthPercent(
          currentSummary.avgEngagementTimeSeconds,
          previousSummary.avgEngagementTimeSeconds,
        ),
        returningUsers:
          currentSummary.returningUsers !== null && previousSummary.returningUsers !== null
            ? calculateGrowthPercent(currentSummary.returningUsers, previousSummary.returningUsers)
            : null,
      },
    },
    daily: {
      current: parseDaily(curDailyResp),
      previous: parseDaily(prevDailyResp),
    },
    monthly,
    topPages,
    trafficSources,
    countries: toDistribution(countriesResp, true),
    cities,
    devices: toDistribution(devicesResp, false),
    browsers: toDistribution(browsersResp, false),
    growthReport: {
      daily: buildGrowthCard('Daily growth', `${range.endDate} vs. ${prevDay}`, gDailyCur, gDailyPrev),
      weekly: buildGrowthCard('Weekly growth', `${weekStart}–${range.endDate} vs. prior 7d`, gWeeklyCur, gWeeklyPrev),
      monthly: buildGrowthCard('Monthly growth', `${month30Start}–${range.endDate} vs. prior 30d`, gMonthlyCur, gMonthlyPrev),
    },
  };

  reportCache.set(cacheKey, { payload, cachedAtMs: Date.now() });
  return payload;
}
