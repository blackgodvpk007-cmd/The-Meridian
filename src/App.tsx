/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { BASE_ARTICLES } from './utils/defaultEdition';
import { CategoryCode, type Article } from './types/news';
import {
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  filterArticles,
  getFrontPageSlots,
  getReadingMinutesLabel,
  mergeArticles,
} from './utils/newsLogic';
import { Masthead } from './components/Masthead';
import { HeroFeature } from './components/HeroFeature';
import { SecondaryGrid } from './components/SecondaryGrid';
import { SidebarPanel } from './components/SidebarPanel';
import { ArticleReaderModal } from './components/ArticleReaderModal';
import { PublishNewsPage } from './components/PublishNewsPage';
import { AnalyticsDashboardPage } from './components/AnalyticsDashboardPage';
import { Footer } from './components/Footer';
import { initAnalytics, trackCategoryView, trackPageView } from './lib/analytics';

function normalizePathname(raw: string): string {
  if (raw.length > 1 && raw.endsWith('/')) {
    return raw.slice(0, -1);
  }
  return raw || '/';
}

function getArticleSlugFromPath(pathname: string): string | null {
  if (!pathname.startsWith('/article/')) {
    return null;
  }
  const encodedSlug = pathname.slice('/article/'.length);
  if (!encodedSlug || encodedSlug.includes('/')) {
    return null;
  }
  try {
    return decodeURIComponent(encodedSlug);
  } catch {
    return null;
  }
}

function setMetaContent(selector: string, content: string) {
  const element = document.querySelector<HTMLMetaElement>(selector);
  if (element) {
    element.content = content;
  }
}

function isPublishRoute(loc: Location): boolean {
  const path = normalizePathname(loc.pathname);
  if (path === '/publish-news' || path.endsWith('/publish-news')) {
    return true;
  }
  const hash = loc.hash.toLowerCase();
  if (hash === '#/publish-news' || hash === '#publish-news') {
    return true;
  }
  return new URLSearchParams(loc.search).has('publish-news');
}

function isAnalyticsRoute(loc: Location): boolean {
  const path = normalizePathname(loc.pathname);
  if (path === '/analytics' || path.endsWith('/analytics')) {
    return true;
  }
  const hash = loc.hash.toLowerCase();
  if (hash === '#/analytics' || hash === '#analytics') {
    return true;
  }
  return new URLSearchParams(loc.search).has('analytics');
}

function getCurrentRouteKey(): string {
  if (typeof window === 'undefined') {
    return '/';
  }
  if (isPublishRoute(window.location)) {
    return '/publish-news';
  }
  if (isAnalyticsRoute(window.location)) {
    return '/analytics';
  }
  return normalizePathname(window.location.pathname);
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => getCurrentRouteKey());
  const [customPublishedArticles, setCustomPublishedArticles] = useState<Article[]>([]);
  const [activeCategory, setActiveCategory] = useState<CategoryCode>(CategoryCode.Headlines);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSpotlightIndex, setActiveSpotlightIndex] = useState(0);
  const [activeArticle, setActiveArticle] = useState<Article | null>(null);

  const defaultSeoRef = useRef<{
    title: string;
    description: string;
    ogTitle: string;
    ogDescription: string;
  } | null>(null);

  if (!defaultSeoRef.current && typeof document !== 'undefined') {
    defaultSeoRef.current = {
      title: document.title,
      description:
        document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? '',
      ogTitle:
        document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content ??
        document.title,
      ogDescription:
        document.querySelector<HTMLMetaElement>('meta[property="og:description"]')?.content ?? '',
    };
  }

  const loadPublishedArticles = useCallback(async () => {
    const collectionPath = 'news_articles';
    try {
      const publishedQuery = query(
        collection(db, collectionPath),
        where('status', '==', 'published'),
        limit(50),
      );
      const snapshot = await getDocs(publishedQuery);
      const docs = snapshot.docs
        .map((docSnap) => ({ ...(docSnap.data() as Article), id: docSnap.id }))
        .sort((a, b) => {
          const dateCompare = String(b.publishedIsoDate || '').localeCompare(
            String(a.publishedIsoDate || ''),
          );
          if (dateCompare !== 0) return dateCompare;
          return String(b.updatedAt || b.createdAt || '').localeCompare(
            String(a.updatedAt || a.createdAt || ''),
          );
        });
      setCustomPublishedArticles(docs);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      } catch {
        // Fallback to server API if client Firestore read is temporarily blocked
      }
      try {
        const res = await fetch('/api/articles');
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.articles)) {
          setCustomPublishedArticles(data.articles);
        }
      } catch {
        // Keep bundled Meridian edition visible when offline
      }
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    void loadPublishedArticles();
    void initAnalytics();
  }, [loadPublishedArticles]);

  useEffect(() => {
    const syncRoute = () => {
      setPathname(getCurrentRouteKey());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const allArticles = useMemo(
    () => mergeArticles(customPublishedArticles, BASE_ARTICLES),
    [customPublishedArticles],
  );

  // Sync /article/:slug deep-links and browser back/forward with the article reader
  useEffect(() => {
    if (pathname === '/publish-news' || pathname === '/analytics') {
      return;
    }
    const slug = getArticleSlugFromPath(pathname);
    if (!slug) {
      setActiveArticle(null);
      return;
    }
    const match = allArticles.find((a) => a.slug === slug) ?? null;
    setActiveArticle(match);
  }, [pathname, allArticles]);

  // Dynamic SEO metadata when reading an article
  useEffect(() => {
    if (pathname === '/publish-news' || pathname === '/analytics') {
      return;
    }
    const defaults = defaultSeoRef.current;
    if (!defaults) {
      return;
    }
    if (activeArticle) {
      const title = activeArticle.seoTitle?.trim() || `${activeArticle.title} — The Meridian`;
      const description = activeArticle.seoDescription?.trim() || activeArticle.summary;
      document.title = title;
      setMetaContent('meta[name="description"]', description);
      setMetaContent('meta[property="og:title"]', title);
      setMetaContent('meta[property="og:description"]', description);
    } else {
      document.title = defaults.title;
      setMetaContent('meta[name="description"]', defaults.description);
      setMetaContent('meta[property="og:title"]', defaults.ogTitle);
      setMetaContent('meta[property="og:description"]', defaults.ogDescription);
    }
  }, [activeArticle, pathname]);

  // Deduplicated GA4 SPA page-view tracking (private /publish-news and /analytics routes are skipped)
  useEffect(() => {
    if (pathname === '/publish-news' || pathname === '/analytics') {
      return;
    }
    const pageTitle = activeArticle
      ? activeArticle.seoTitle?.trim() || `${activeArticle.title} — The Meridian`
      : defaultSeoRef.current?.title || document.title;
    trackPageView(pathname, pageTitle);
  }, [pathname, activeArticle]);

  const navigateToHome = useCallback(() => {
    if (
      normalizePathname(window.location.pathname) !== '/' ||
      window.location.hash ||
      window.location.search
    ) {
      window.history.pushState({}, '', '/');
    }
    setActiveArticle(null);
    setPathname('/');
  }, []);

  const handleOpenArticle = useCallback((article: Article) => {
    const nextPath = `/article/${encodeURIComponent(article.slug)}`;
    if (normalizePathname(window.location.pathname) !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setActiveArticle(article);
    setPathname(nextPath);
  }, []);

  const handleCloseArticle = useCallback(() => {
    if (normalizePathname(window.location.pathname) !== '/') {
      window.history.pushState({}, '', '/');
    }
    setActiveArticle(null);
    setPathname('/');
  }, []);

  const frontPage = useMemo(() => getFrontPageSlots(allArticles), [allArticles]);

  const filteredArticles = useMemo(
    () => filterArticles(allArticles, activeCategory, searchQuery, CATEGORIES),
    [allArticles, activeCategory, searchQuery],
  );

  const isFilteredView =
    activeCategory !== CategoryCode.Headlines || searchQuery.trim().length > 0;

  const activeCategoryMeta = useMemo(
    () => CATEGORIES.find((c) => c.code === activeCategory) ?? CATEGORIES[0],
    [activeCategory],
  );

  const relatedArticles = useMemo(() => {
    if (!activeArticle) return [];
    const sameCategory = allArticles.filter(
      (a) => a.id !== activeArticle.id && a.category === activeArticle.category,
    );
    const others = allArticles.filter(
      (a) => a.id !== activeArticle.id && a.category !== activeArticle.category,
    );
    return [...sameCategory, ...others].slice(0, 4);
  }, [activeArticle, allArticles]);

  if (pathname === '/publish-news') {
    return (
      <PublishNewsPage
        existingPublicArticles={allArticles}
        onArticlesChanged={loadPublishedArticles}
        onNavigateHome={navigateToHome}
      />
    );
  }

  if (pathname === '/analytics') {
    return (
      <AnalyticsDashboardPage
        articles={allArticles}
        onOpenArticle={handleOpenArticle}
        onNavigateHome={navigateToHome}
      />
    );
  }

  const handleSelectCategory = (code: CategoryCode) => {
    setActiveCategory(code);
    if (code === CategoryCode.Headlines) {
      setSearchQuery('');
    }
    trackCategoryView(CATEGORY_LABEL_MAP[code] || code);
  };

  const handleResetFilters = () => {
    setActiveCategory(CategoryCode.Headlines);
    setSearchQuery('');
  };

  const heroToShow = isFilteredView ? filteredArticles[0] ?? null : frontPage.hero;
  const secondaryToShow = isFilteredView ? filteredArticles.slice(1) : frontPage.secondary;

  return (
    <div className="min-h-screen bg-[#FFEEDD] text-[#231115]">
      <Masthead
        categories={CATEGORIES}
        activeCategory={activeCategory}
        onSelectCategory={handleSelectCategory}
        searchOpen={searchOpen}
        searchQuery={searchQuery}
        onToggleSearch={() => setSearchOpen((prev) => !prev)}
        onSearchChange={setSearchQuery}
      />

      <main className="mx-auto max-w-[1320px] px-4 pt-5 sm:px-6 lg:px-8 lg:pt-6">
        {/* Contextual Banner when browsing a specific category or search */}
        {isFilteredView && (
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-[#66001F]/25 pb-3">
            <div>
              {searchQuery.trim() && (
                <p className="text-xs font-semibold text-[#66001F]">Search Results</p>
              )}
              <h2 className="mt-0.5 font-editorial text-2xl font-bold text-[#231115] sm:text-3xl">
                {searchQuery.trim()
                  ? `Showing matches for “${searchQuery.trim()}”`
                  : activeCategoryMeta.label}
              </h2>
              {!searchQuery.trim() && (
                <p className="mt-1 text-sm text-[#5C3A41]">{activeCategoryMeta.description}</p>
              )}
            </div>

            <div className="flex items-center gap-4">
              <span className="font-mono text-xs tabular-nums text-[#5C3A41]">
                {filteredArticles.length}{' '}
                {filteredArticles.length === 1 ? 'report' : 'reports'}
              </span>
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#66001F]/30 px-3 text-xs font-semibold text-[#66001F] transition-colors hover:bg-[#FFD8BE]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>All headlines</span>
              </button>
            </div>
          </div>
        )}

        {/* Full-Width Lead Hero Feature */}
        {heroToShow ? (
          <HeroFeature
            article={heroToShow}
            onOpenArticle={handleOpenArticle}
          />
        ) : (
          <div className="flex flex-col items-center justify-center rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/45 px-6 py-20 text-center">
            <p className="font-editorial text-2xl font-bold text-[#231115]">
              No reports match your search
            </p>
            <p className="mt-2 max-w-md text-sm text-[#5C3A41]">
              Try broadening your keyword or returning to all front-page headlines across our
              eight desks.
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-sm bg-[#66001F] px-5 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Return to Front Page</span>
            </button>
          </div>
        )}

        {/* Two-Column Broadsheet Layout Below the Lead Hero Image */}
        <div className="mt-6 grid grid-cols-1 items-start gap-7 lg:mt-8 lg:grid-cols-12 lg:gap-8">
          {/* Left Main Column (~68% width): 3-Card Row + More Dispatches */}
          <div className="lg:col-span-8">
            {heroToShow && (
              <SecondaryGrid
                articles={secondaryToShow}
                onOpenArticle={handleOpenArticle}
                heading={isFilteredView && secondaryToShow.length > 0 ? 'More in This View' : undefined}
                excludeImageUrl={isFilteredView ? heroToShow.imageUrl : undefined}
              />
            )}

            {/* Editorial Archive Ledger on Front Page */}
            {!isFilteredView && frontPage.archive.length > 0 && (
              <section aria-label="More dispatches" className="mt-10 border-t-2 border-[#66001F] pt-5">
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="font-editorial text-xl font-bold text-[#231115]">
                    More Dispatches
                  </h2>
                  <span className="text-xs text-[#5C3A41]">From our regional bureaus</span>
                </div>

                <ul className="divide-y divide-[#66001F]/18">
                  {frontPage.archive.slice(0, 5).map((item) => (
                    <li key={item.id} className="py-4">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C3A41]">
                        <span className="font-semibold text-[#66001F]">
                          {CATEGORY_LABEL_MAP[item.category]}
                        </span>
                        <span aria-hidden="true" className="opacity-50">
                          ·
                        </span>
                        <span>{item.bureau}</span>
                        <span aria-hidden="true" className="opacity-50">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">{item.timeAgo}</span>
                        <span aria-hidden="true" className="opacity-50">
                          ·
                        </span>
                        <span>{getReadingMinutesLabel(item.readMinutes)}</span>
                      </div>
                      <h3 className="mt-1 font-editorial text-lg font-semibold leading-snug text-[#231115]">
                        <button
                          type="button"
                          onClick={() => handleOpenArticle(item)}
                          className="text-left transition-colors hover:text-[#66001F]"
                        >
                          {item.title}
                        </button>
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-[#4F3238]">
                        {item.summary}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Right Highlighted Sidebar Column (#FFD8BE) */}
          <div className="lg:col-span-4 lg:sticky lg:top-6">
            <SidebarPanel
              spotlights={frontPage.spotlights}
              activeSpotlightIndex={activeSpotlightIndex}
              onSelectSpotlight={setActiveSpotlightIndex}
              wireArticles={frontPage.wire}
              onOpenArticle={handleOpenArticle}
            />
          </div>
        </div>
      </main>

      <Footer categories={CATEGORIES} onSelectCategory={handleSelectCategory} />

      <ArticleReaderModal
        article={activeArticle}
        relatedArticles={relatedArticles}
        onClose={handleCloseArticle}
        onSelectRelated={handleOpenArticle}
      />
    </div>
  );
}
