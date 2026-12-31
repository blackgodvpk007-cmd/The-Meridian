import { CategoryCode, type Article, type CategoryDefinition, type FrontPageSlots } from '../types/news';

export const CATEGORY_LABEL_MAP: Record<CategoryCode, string> = {
  [CategoryCode.Headlines]: 'Headlines',
  [CategoryCode.GlobalAffairs]: 'Global Affairs',
  [CategoryCode.MarketWatch]: 'Market Watch',
  [CategoryCode.AiAndTech]: 'AI & Tech',
  [CategoryCode.Economy]: 'Economy',
  [CategoryCode.Culture]: 'Culture',
  [CategoryCode.Health]: 'Health & Mind',
  [CategoryCode.Trade]: 'Industry & Trade',
};

export const CATEGORIES: CategoryDefinition[] = [
  {
    code: CategoryCode.Headlines,
    label: 'Headlines',
    description: 'Top dispatches and front-page analysis across all Meridian desks.',
  },
  {
    code: CategoryCode.GlobalAffairs,
    label: 'Global Affairs',
    description: 'Diplomacy, cross-border infrastructure, and international policy.',
  },
  {
    code: CategoryCode.MarketWatch,
    label: 'Market Watch',
    description: 'Sovereign debt, equities, currencies, and institutional capital flows.',
  },
  {
    code: CategoryCode.AiAndTech,
    label: 'AI & Tech',
    description: 'Semiconductors, computing architecture, and industrial research.',
  },
  {
    code: CategoryCode.Economy,
    label: 'Economy',
    description: 'Regional labor trends, fiscal policy, and household balance sheets.',
  },
  {
    code: CategoryCode.Culture,
    label: 'Culture',
    description: 'Architecture, exhibitions, literature, and contemporary craft.',
  },
  {
    code: CategoryCode.Health,
    label: 'Health & Mind',
    description: 'Clinical research, preventive medicine, and public wellbeing.',
  },
  {
    code: CategoryCode.Trade,
    label: 'Industry & Trade',
    description: 'Maritime corridors, energy grids, manufacturing, and supply chains.',
  },
];

export function filterArticles(
  articles: Article[],
  category: CategoryCode,
  query: string,
  categories?: CategoryDefinition[],
): Article[] {
  const normalizedQuery = query.trim().toLowerCase();

  return articles.filter((article) => {
    const matchesCategory = category === CategoryCode.Headlines || article.category === category;
    if (!matchesCategory) {
      return false;
    }

    if (!normalizedQuery) {
      return true;
    }

    const categoryLabel =
      categories?.find((c) => c.code === article.category)?.label ??
      CATEGORY_LABEL_MAP[article.category] ??
      article.category;

    const searchableText = [
      article.title,
      article.deck,
      article.summary,
      article.author,
      article.bureau,
      article.category,
      categoryLabel,
      ...article.body,
    ]
      .join(' ')
      .toLowerCase();

    return searchableText.includes(normalizedQuery);
  });
}

export function getFrontPageSlots(articles: Article[]): FrontPageSlots {
  const customPublished = articles.filter((a) => a.isCustom && a.status !== 'draft');
  const hero =
    customPublished.find((a) => a.placement === 'hero') ??
    articles.find((a) => a.placement === 'hero') ??
    articles[0] ??
    null;

  const customSecondary = customPublished.filter(
    (a) => a.placement === 'secondary' && a.id !== hero?.id,
  );
  const sampleSecondary = articles.filter(
    (a) => !a.isCustom && a.placement === 'secondary' && a.id !== hero?.id,
  );
  const secondary = [...customSecondary, ...sampleSecondary].slice(0, 3);

  const customSpotlights = customPublished.filter((a) => a.placement === 'spotlight');
  const sampleSpotlights = articles
    .filter((a) => typeof a.spotlightOrder === 'number')
    .sort((a, b) => (a.spotlightOrder ?? 99) - (b.spotlightOrder ?? 99));
  const spotlights = [...customSpotlights, ...sampleSpotlights]
    .filter((item, idx, arr) => arr.findIndex((other) => other.id === item.id) === idx)
    .slice(0, 3);

  const usedIds = new Set<string>([
    ...(hero ? [hero.id] : []),
    ...secondary.map((a) => a.id),
  ]);

  const wire = articles
    .filter((a) => a.id !== hero?.id && a.id !== spotlights[0]?.id)
    .slice(0, 7);

  const archive = articles.filter((a) => !usedIds.has(a.id));

  return { hero, secondary, spotlights, wire, archive };
}

export function mergeArticles(publishedCustom: Article[], baseArticles: Article[]): Article[] {
  const visibleCustom = publishedCustom.filter((a) => a.status !== 'draft');
  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const merged: Article[] = [];

  for (const article of [...visibleCustom, ...baseArticles]) {
    if (seenIds.has(article.id) || seenSlugs.has(article.slug)) {
      continue;
    }
    seenIds.add(article.id);
    seenSlugs.add(article.slug);
    merged.push(article);
  }
  return merged;
}

export function slugifyTitle(value: string): string {
  const cleaned = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || 'untitled-report';
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function estimateReadMinutes(paragraphs: string[]): number {
  const words = paragraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 210));
}

export function formatDisplayDate(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getReadingMinutesLabel(minutes: number): string {
  const safeMinutes = Math.max(1, Math.round(minutes));
  return `${safeMinutes} min read`;
}

export function computeReadingProgress(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number {
  const maxScroll = scrollHeight - clientHeight;
  if (maxScroll <= 0) {
    return 100;
  }
  const ratio = (scrollTop / maxScroll) * 100;
  return Math.max(0, Math.min(100, Math.round(ratio)));
}

export function validateNewsletterEmail(rawEmail: string): { valid: boolean; error: string | null } {
  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter an email address.' };
  }
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailPattern.test(trimmed)) {
    return { valid: false, error: 'Please enter a valid email address (for example, reader@domain.com).' };
  }
  return { valid: true, error: null };
}

