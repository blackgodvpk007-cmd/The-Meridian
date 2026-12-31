import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Share2, X } from 'lucide-react';
import type { Article } from '../types/news';
import {
  CATEGORY_LABEL_MAP,
  computeReadingProgress,
  getReadingMinutesLabel,
  isSafeHttpUrl,
} from '../utils/newsLogic';
import { EditorialImage } from './EditorialImage';

interface ArticleReaderModalProps {
  article: Article | null;
  relatedArticles: Article[];
  onClose: () => void;
  onSelectRelated: (article: Article) => void;
  previewMode?: boolean;
}

export function ArticleReaderModal({
  article,
  relatedArticles,
  onClose,
  onSelectRelated,
  previewMode = false,
}: ArticleReaderModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!article) return;

    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTop = 0;
      setProgress(
        computeReadingProgress(0, container.scrollHeight, container.clientHeight),
      );
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [article, onClose]);

  if (!article) {
    return null;
  }

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setProgress(computeReadingProgress(el.scrollTop, el.scrollHeight, el.clientHeight));
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/article/${encodeURIComponent(article.slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reader-article-title"
      className="fixed inset-0 z-50 flex flex-col bg-[#FFEEDD]"
    >
      {/* Top Reader Toolbar */}
      <div className="relative shrink-0 border-b border-[#66001F]/20 bg-[#FFEEDD]">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center gap-2 text-xs font-semibold text-[#231115] transition-colors hover:text-[#66001F] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
            <span>{previewMode ? 'Back to Editor' : 'Back to The Meridian'}</span>
          </button>

          <span className="hidden font-editorial text-lg font-bold text-[#231115] sm:inline">
            {previewMode ? 'Article Preview' : 'The Meridian'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              aria-label="Copy article link"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#66001F]/25 px-3 text-xs font-semibold text-[#231115] transition-colors hover:border-[#66001F] hover:bg-[#FFD8BE]/60 whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />
                  <span className="hidden sm:inline">Share</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close article reader"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#5C3A41] transition-colors hover:bg-[#FFD8BE] hover:text-[#66001F]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Reading Progress Bar */}
        <div
          aria-hidden="true"
          className="h-[3px] w-full bg-[#66001F]/10"
        >
          <div
            className="h-full bg-[#66001F] transition-transform duration-150 ease-out origin-left"
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
      </div>

      {/* Scrollable Full-Width Broadsheet Reading Canvas */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
      >
        <article className="mx-auto max-w-[1320px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          {/* Full-Width Article Masthead */}
          <header className="border-b-2 border-[#66001F] pb-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium tracking-wide text-[#5C3A41]">
              <span className="font-semibold text-[#66001F]">
                {CATEGORY_LABEL_MAP[article.category]}
              </span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span>{article.bureau}</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span className="font-mono tabular-nums">{article.publishedAt}</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span>{getReadingMinutesLabel(article.readMinutes)}</span>
            </div>

            <h1
              id="reader-article-title"
              className="mt-3 max-w-5xl font-editorial text-[clamp(2rem,3.9vw,3.35rem)] font-bold leading-[1.1] text-[#231115]"
            >
              {article.title}
            </h1>

            <p className="mt-3.5 max-w-4xl text-base leading-relaxed text-[#4F3238] sm:text-lg">
              {article.deck}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#5C3A41]">
              <span>
                By <span className="font-semibold text-[#231115]">{article.author}</span>
                <span className="mx-2 opacity-50" aria-hidden="true">
                  ·
                </span>
                {previewMode ? (
                  <span>Draft Preview</span>
                ) : (
                  <span>Updated {article.timeAgo}</span>
                )}
              </span>
              <span className="font-mono tabular-nums">{article.publishedAt}</span>
            </div>
          </header>

          {/* Full-Width Lead Photograph & Figure Caption */}
          <figure className="mt-6">
            <div className="overflow-hidden rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40">
              <EditorialImage
                src={article.imageUrl}
                alt={article.imageAlt}
                fallbackLabel={CATEGORY_LABEL_MAP[article.category]}
                priority
                className="aspect-[16/10] w-full sm:aspect-[2/1] lg:aspect-[2.4/1]"
              />
            </div>
            {article.imageCaption && (
              <figcaption className="mt-2.5 text-xs italic text-[#5C3A41]">
                {article.imageCaption}
              </figcaption>
            )}
          </figure>

          {/* Asymmetric Two-Column Reading Body (8/4 Split Matching Front Page) */}
          <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Main Story Prose */}
            <div className="space-y-6 text-[17px] leading-[1.82] text-[#231115] lg:col-span-8">
              {article.body.map((paragraph, index) => (
                <div key={index}>
                  <p className={index === 0 ? 'drop-cap' : ''}>{paragraph}</p>
                  {index === 1 && article.pullQuote && (
                    <blockquote className="my-8 border-y border-[#66001F]/25 px-4 py-6 text-center font-editorial text-xl italic leading-snug text-[#66001F] sm:text-2xl">
                      “{article.pullQuote}”
                    </blockquote>
                  )}
                </div>
              ))}

              {/* Additional Article Images */}
              {article.additionalImages && article.additionalImages.length > 0 && (
                <div className="mt-8 space-y-6 pt-2">
                  {article.additionalImages.map((img, idx) => (
                    <figure key={`${img.url}-${idx}`}>
                      <div className="overflow-hidden rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40">
                        <EditorialImage
                          src={img.url}
                          alt={img.alt || img.caption || `${article.title} photograph ${idx + 2}`}
                          fallbackLabel={CATEGORY_LABEL_MAP[article.category]}
                          className="aspect-[16/10] w-full"
                        />
                      </div>
                      {img.caption && (
                        <figcaption className="mt-2 text-xs italic text-[#5C3A41]">
                          {img.caption}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              )}
            </div>

            {/* Right Companion Rail (#FFD8BE) */}
            <aside
              aria-label="Report details and further reading"
              className="rounded-sm border border-[#66001F]/20 bg-[#FFD8BE] p-5 lg:col-span-4 lg:sticky lg:top-6"
            >
              <div>
                <h2 className="text-xs font-bold tracking-wide text-[#66001F]">
                  Report Details
                </h2>
                <dl className="mt-3 divide-y divide-[#66001F]/18 text-xs">
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-[#5C3A41]">Section</dt>
                    <dd className="text-right font-semibold text-[#231115]">
                      {CATEGORY_LABEL_MAP[article.category]}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-[#5C3A41]">Bureau</dt>
                    <dd className="text-right font-semibold text-[#231115]">{article.bureau}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-[#5C3A41]">Reporter</dt>
                    <dd className="text-right font-semibold text-[#231115]">{article.author}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-[#5C3A41]">Published</dt>
                    <dd className="text-right font-mono tabular-nums text-[#231115]">
                      {article.publishedAt}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4 py-2">
                    <dt className="text-[#5C3A41]">Reading Time</dt>
                    <dd className="text-right font-medium text-[#231115]">
                      {getReadingMinutesLabel(article.readMinutes)}
                    </dd>
                  </div>
                  {article.sourceUrl && isSafeHttpUrl(article.sourceUrl) && (
                    <div className="flex justify-between gap-4 py-2">
                      <dt className="text-[#5C3A41]">Source</dt>
                      <dd className="text-right">
                        <a
                          href={article.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-[#66001F] underline underline-offset-4 hover:text-[#490016]"
                        >
                          Original report
                        </a>
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {relatedArticles.length > 0 && (
                <div className="mt-6 border-t border-[#66001F]/25 pt-5">
                  <h2 className="text-xs font-bold tracking-wide text-[#66001F]">
                    Further Reading
                  </h2>
                  <ul className="mt-2 divide-y divide-[#66001F]/18">
                    {relatedArticles.map((related) => (
                      <li key={related.id} className="py-3.5 first:pt-2 last:pb-0">
                        <button
                          type="button"
                          onClick={() => onSelectRelated(related)}
                          className="group block w-full text-left"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#5C3A41]">
                            <span className="font-semibold text-[#66001F]">
                              {CATEGORY_LABEL_MAP[related.category]}
                            </span>
                            <span aria-hidden="true" className="opacity-50">
                              ·
                            </span>
                            <span>{getReadingMinutesLabel(related.readMinutes)}</span>
                          </div>
                          <h3 className="mt-1 font-editorial text-[15px] font-bold leading-snug text-[#231115] transition-colors group-hover:text-[#66001F]">
                            {related.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#4F3238]">
                            {related.summary}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
          </div>
        </article>
      </div>
    </div>
  );
}
