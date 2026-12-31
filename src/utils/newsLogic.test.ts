import test from 'node:test';
import assert from 'node:assert/strict';
import { CategoryCode, type Article } from '../types/news';
import {
  computeReadingProgress,
  estimateReadMinutes,
  filterArticles,
  formatDisplayDate,
  getFrontPageSlots,
  getReadingMinutesLabel,
  isSafeHttpUrl,
  mergeArticles,
  slugifyTitle,
  validateNewsletterEmail,
} from './newsLogic';

const sampleArticles: Article[] = [
  {
    id: 'a1',
    slug: 'port-corridor',
    category: CategoryCode.Trade,
    title: 'Green Maritime Corridors Redraw Global Shipping',
    deck: 'Major ports unify shore-power tariffs.',
    summary: 'Coastal terminals agree on electric berth standards.',
    author: 'Elena Vance',
    bureau: 'Rotterdam',
    publishedAt: 'December 24, 2026',
    timeAgo: '1h ago',
    readMinutes: 6,
    imageAlt: 'Aerial port view',
    imageCaption: 'Fig. 1 — Deep-water berths at dusk.',
    pullQuote: 'Ports now compete on carbon speed.',
    body: ['Shore power investments are accelerating across major shipping lanes.'],
    placement: 'hero',
  },
  {
    id: 'a2',
    slug: 'central-bank-shift',
    category: CategoryCode.MarketWatch,
    title: 'Bond Desks Reprice Continental Growth',
    deck: 'Sovereign yields steady after guidance.',
    summary: 'Traders digest revised inflation bands.',
    author: 'Henrik Lind',
    bureau: 'Frankfurt',
    publishedAt: 'December 24, 2026',
    timeAgo: '2h ago',
    readMinutes: 4,
    imageAlt: 'Exchange hall',
    imageCaption: 'Fig. 2 — Morning exchange floor.',
    pullQuote: 'Liquidity remains anchored in long duration.',
    body: ['Institutional buyers shifted into intermediate debt instruments.'],
    placement: 'secondary',
  },
  {
    id: 'a3',
    slug: 'optical-chips',
    category: CategoryCode.AiAndTech,
    title: 'Photonic Wafers Enter Pilot Production',
    deck: 'Optical interconnects cut datacenter heat.',
    summary: 'New fabrication lines target low-power inference.',
    author: 'Kenji Sato',
    bureau: 'Kyoto',
    publishedAt: 'December 23, 2026',
    timeAgo: '4h ago',
    readMinutes: 5,
    imageAlt: 'Cleanroom wafer',
    imageCaption: 'Fig. 3 — Lithography inspection.',
    pullQuote: 'Light moves faster and cooler than copper.',
    body: ['Foundries report higher yields on silicon photonics packages.'],
    placement: 'secondary',
    spotlightOrder: 2,
  },
  {
    id: 'a4',
    slug: 'botanical-trials',
    category: CategoryCode.Health,
    title: 'Clinical Conservatories Expand Preventive Studies',
    deck: 'Compound libraries enter human trials.',
    summary: 'Hospitals pair botanical chemistry with genomics.',
    author: 'Amara Osei',
    bureau: 'Zurich',
    publishedAt: 'December 23, 2026',
    timeAgo: '5h ago',
    readMinutes: 7,
    imageAlt: 'Research conservatory',
    imageCaption: 'Fig. 4 — Medicinal specimen hall.',
    pullQuote: 'Biodiversity remains an irreplaceable pharmacopoeia.',
    body: ['Researchers catalogued over 300 active botanical extracts.'],
    placement: 'spotlight',
    spotlightOrder: 1,
  },
  {
    id: 'a5',
    slug: 'sculpture-biennale',
    category: CategoryCode.Culture,
    title: 'Travertine and Bronze Take Over the Winter Biennale',
    deck: 'Curators favor slow craft over screens.',
    summary: 'Tactile sculpture draws record attendance.',
    author: 'Clara Moreau',
    bureau: 'Paris',
    publishedAt: 'December 22, 2026',
    timeAgo: '1d ago',
    readMinutes: 4,
    imageAlt: 'Art gallery',
    imageCaption: 'Fig. 5 — Main sunlit gallery.',
    pullQuote: 'Silence has become a luxury in museums.',
    body: ['Visitors spent twice as long with monumental carved works.'],
    placement: 'secondary',
    spotlightOrder: 3,
  },
];

test('filterArticles returns all articles for Headlines and filters by category', () => {
  assert.equal(filterArticles(sampleArticles, CategoryCode.Headlines, '').length, 5);
  const techOnly = filterArticles(sampleArticles, CategoryCode.AiAndTech, '');
  assert.equal(techOnly.length, 1);
  assert.equal(techOnly[0].id, 'a3');
});

test('filterArticles searches title, bureau, author, and body case-insensitively', () => {
  const byBureau = filterArticles(sampleArticles, CategoryCode.Headlines, 'zurich');
  assert.equal(byBureau.length, 1);
  assert.equal(byBureau[0].id, 'a4');

  const byBody = filterArticles(sampleArticles, CategoryCode.Headlines, 'photonics');
  assert.equal(byBody.length, 1);
  assert.equal(byBody[0].id, 'a3');

  const byCategoryAndQuery = filterArticles(sampleArticles, CategoryCode.Trade, 'photonics');
  assert.equal(byCategoryAndQuery.length, 0);
});

test('getFrontPageSlots populates hero, 3 secondary cards, and ordered spotlights', () => {
  const slots = getFrontPageSlots(sampleArticles);
  assert.equal(slots.hero?.id, 'a1');
  assert.equal(slots.secondary.length, 3);
  assert.deepEqual(
    slots.spotlights.map((s) => s.id),
    ['a4', 'a3', 'a5'],
  );
  assert.equal(slots.wire.some((w) => w.id === 'a1'), false);
});

test('getReadingMinutesLabel enforces minimum 1 minute', () => {
  assert.equal(getReadingMinutesLabel(0), '1 min read');
  assert.equal(getReadingMinutesLabel(5.4), '5 min read');
});

test('computeReadingProgress clamps percentage cleanly', () => {
  assert.equal(computeReadingProgress(0, 500, 800), 100);
  assert.equal(computeReadingProgress(0, 2000, 1000), 0);
  assert.equal(computeReadingProgress(500, 2000, 1000), 50);
  assert.equal(computeReadingProgress(1500, 2000, 1000), 100);
});

test('validateNewsletterEmail catches empty and malformed addresses', () => {
  assert.equal(validateNewsletterEmail('').valid, false);
  assert.equal(validateNewsletterEmail('not-an-email').valid, false);
  assert.equal(validateNewsletterEmail('editor@meridian.news').valid, true);
});

test('mergeArticles puts published custom articles first and excludes drafts and duplicates', () => {
  const customDraft: Article = {
    ...sampleArticles[0],
    id: 'pub-draft',
    slug: 'unpublished-draft',
    status: 'draft',
    isCustom: true,
  };
  const customPublished: Article = {
    ...sampleArticles[0],
    id: 'pub-live',
    slug: 'fresh-edition-report',
    title: 'Fresh Daily Edition Report',
    status: 'published',
    isCustom: true,
    placement: 'secondary',
  };
  const merged = mergeArticles([customDraft, customPublished], sampleArticles);
  assert.equal(merged[0].id, 'pub-live');
  assert.equal(merged.some((a) => a.id === 'pub-draft'), false);

  const slots = getFrontPageSlots(merged);
  assert.equal(slots.secondary[0].id, 'pub-live');
  assert.equal(slots.wire[0].id, 'pub-live');
});

test('slugifyTitle produces clean lowercase URL slugs', () => {
  assert.equal(slugifyTitle('Global Summit: 2026 & Beyond!'), 'global-summit-2026-beyond');
  assert.equal(slugifyTitle('   '), 'untitled-report');
});

test('isSafeHttpUrl allows http/https/empty and blocks javascript or data URIs', () => {
  assert.equal(isSafeHttpUrl(''), true);
  assert.equal(isSafeHttpUrl('https://example.com/report'), true);
  assert.equal(isSafeHttpUrl('http://example.com/report'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('estimateReadMinutes and formatDisplayDate work deterministically', () => {
  assert.equal(estimateReadMinutes(['word '.repeat(420)]), 2);
  assert.equal(estimateReadMinutes(['short']), 1);
  assert.equal(formatDisplayDate('2026-12-26'), 'December 26, 2026');
});

