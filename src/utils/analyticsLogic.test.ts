import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateCategoryViews,
  calculateGrowthPercent,
  extractArticleSlugFromPagePath,
  formatCompactNumber,
  formatEngagementTime,
  formatGa4DateLabel,
  formatGrowthPercent,
  isPrivateAnalyticsPath,
  isValidGa4MeasurementId,
  matchArticleByPagePath,
  resolveDateRange,
  shouldTrackPageView,
} from './analyticsLogic.ts';

test('calculateGrowthPercent uses standard formula and returns null when previous is 0', () => {
  assert.equal(calculateGrowthPercent(120, 100), 20);
  assert.equal(calculateGrowthPercent(75, 100), -25);
  assert.equal(calculateGrowthPercent(100, 100), 0);
  assert.equal(calculateGrowthPercent(42, 0), null);
  assert.equal(calculateGrowthPercent(0, 0), null);
  assert.equal(calculateGrowthPercent(10, -5), null);
});

test('formatGrowthPercent formats signed percentages and N/A for null', () => {
  assert.equal(formatGrowthPercent(null), 'N/A');
  assert.equal(formatGrowthPercent(12.34), '+12.3%');
  assert.equal(formatGrowthPercent(-4.56), '-4.6%');
  assert.equal(formatGrowthPercent(0), '0.0%');
});

test('formatEngagementTime handles seconds, minutes, and hours cleanly', () => {
  assert.equal(formatEngagementTime(0), '0s');
  assert.equal(formatEngagementTime(42.4), '42s');
  assert.equal(formatEngagementTime(134), '2m 14s');
  assert.equal(formatEngagementTime(120), '2m');
  assert.equal(formatEngagementTime(3600), '1h');
  assert.equal(formatEngagementTime(3780), '1h 3m');
  assert.equal(formatEngagementTime(-1), '—');
});

test('formatCompactNumber condenses thousands and millions', () => {
  assert.equal(formatCompactNumber(980), '980');
  assert.equal(formatCompactNumber(1240), '1.2K');
  assert.equal(formatCompactNumber(42000), '42K');
  assert.equal(formatCompactNumber(1500000), '1.5M');
});

test('resolveDateRange resolves all presets with previous equivalent period', () => {
  const fixedNow = new Date('2026-06-15T12:00:00Z');

  const today = resolveDateRange('today', { now: fixedNow }).range;
  assert.ok(today);
  assert.equal(today.startDate, '2026-06-15');
  assert.equal(today.endDate, '2026-06-15');
  assert.equal(today.compareStart, '2026-06-14');
  assert.equal(today.compareEnd, '2026-06-14');
  assert.equal(today.dayCount, 1);

  const yesterday = resolveDateRange('yesterday', { now: fixedNow }).range;
  assert.ok(yesterday);
  assert.equal(yesterday.startDate, '2026-06-14');
  assert.equal(yesterday.compareStart, '2026-06-13');

  const last7 = resolveDateRange('7d', { now: fixedNow }).range;
  assert.ok(last7);
  assert.equal(last7.startDate, '2026-06-09');
  assert.equal(last7.endDate, '2026-06-15');
  assert.equal(last7.compareStart, '2026-06-02');
  assert.equal(last7.compareEnd, '2026-06-08');
  assert.equal(last7.dayCount, 7);

  const last30 = resolveDateRange('30d', { now: fixedNow }).range;
  assert.ok(last30);
  assert.equal(last30.dayCount, 30);

  const last90 = resolveDateRange('90d', { now: fixedNow }).range;
  assert.ok(last90);
  assert.equal(last90.dayCount, 90);

  const thisMonth = resolveDateRange('this_month', { now: fixedNow }).range;
  assert.ok(thisMonth);
  assert.equal(thisMonth.startDate, '2026-06-01');
  assert.equal(thisMonth.endDate, '2026-06-15');
  assert.equal(thisMonth.dayCount, 15);

  const prevMonth = resolveDateRange('previous_month', { now: fixedNow }).range;
  assert.ok(prevMonth);
  assert.equal(prevMonth.startDate, '2026-05-01');
  assert.equal(prevMonth.endDate, '2026-05-31');
  assert.equal(prevMonth.dayCount, 31);
});

test('resolveDateRange validates custom and comparison ranges', () => {
  const custom = resolveDateRange('custom', {
    startDate: '2026-05-01',
    endDate: '2026-05-10',
    compareStart: '2026-04-01',
    compareEnd: '2026-04-10',
  });
  assert.equal(custom.error, null);
  assert.equal(custom.range?.compareStart, '2026-04-01');

  const inverted = resolveDateRange('custom', {
    startDate: '2026-05-10',
    endDate: '2026-05-01',
  });
  assert.equal(inverted.range, null);
  assert.ok(inverted.error);

  const badDate = resolveDateRange('custom', {
    startDate: '2026-02-31',
    endDate: '2026-03-01',
  });
  assert.equal(badDate.range, null);
  assert.ok(badDate.error);
});

test('isValidGa4MeasurementId accepts real-looking G- IDs and rejects placeholders', () => {
  assert.equal(isValidGa4MeasurementId('G-AB12CD34EF'), true);
  assert.equal(isValidGa4MeasurementId(' g-9z8y7x6w '), true);
  assert.equal(isValidGa4MeasurementId('G-XXXXXXXXXX'), false);
  assert.equal(isValidGa4MeasurementId('G-0000000000'), false);
  assert.equal(isValidGa4MeasurementId('UA-12345-1'), false);
  assert.equal(isValidGa4MeasurementId(''), false);
  assert.equal(isValidGa4MeasurementId(null), false);
});

test('SPA page view deduplication skips private routes and duplicate hits', () => {
  assert.equal(isPrivateAnalyticsPath('/publish-news'), true);
  assert.equal(isPrivateAnalyticsPath('/analytics/'), true);
  assert.equal(isPrivateAnalyticsPath('/article/global-shift'), false);

  assert.equal(shouldTrackPageView('/', null, '/'), true);
  assert.equal(shouldTrackPageView('/', '/', '/'), false);
  assert.equal(shouldTrackPageView('/article/test', '/', '/article/test'), true);
  assert.equal(shouldTrackPageView('/analytics', '/', '/analytics'), false);
  assert.equal(shouldTrackPageView('/publish-news', '/', '/publish-news'), false);
});

test('article matching and category aggregation map URLs accurately', () => {
  const articles = [
    { id: '1', slug: 'botany-genomics', title: 'Botany', category: 'HM' },
    { id: '2', slug: 'port-automation', title: 'Ports', category: 'IT' },
  ];
  assert.equal(extractArticleSlugFromPagePath('/article/botany-genomics?ref=home'), 'botany-genomics');
  assert.equal(matchArticleByPagePath('/article/botany-genomics', articles)?.id, '1');
  assert.equal(matchArticleByPagePath('/', articles), null);

  const grouped = aggregateCategoryViews(
    [
      { pagePath: '/article/botany-genomics', pageViews: 300, activeUsers: 180 },
      { pagePath: '/article/port-automation', pageViews: 120, activeUsers: 90 },
      { pagePath: '/', pageViews: 500, activeUsers: 400 },
    ],
    articles,
    { HM: 'Health & Mind', IT: 'Industry & Trade' },
  );
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].categoryCode, 'HM');
  assert.equal(grouped[0].pageViews, 300);
  assert.equal(grouped[1].categoryCode, 'IT');
});

test('formatGa4DateLabel renders GA4 YYYYMMDD and YYYYMM formats', () => {
  assert.equal(formatGa4DateLabel('20260615'), 'Jun 15');
  assert.equal(formatGa4DateLabel('202606'), 'Jun 26');
});
