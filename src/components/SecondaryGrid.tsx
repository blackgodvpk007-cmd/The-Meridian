import type { Article } from '../types/news';
import { CATEGORY_LABEL_MAP, getReadingMinutesLabel } from '../utils/newsLogic';
import { EditorialImage } from './EditorialImage';

interface SecondaryGridProps {
  articles: Article[];
  onOpenArticle: (article: Article) => void;
  heading?: string;
  excludeImageUrl?: string;
}

export function SecondaryGrid({
  articles,
  onOpenArticle,
  heading,
  excludeImageUrl,
}: SecondaryGridProps) {
  if (articles.length === 0) {
    return null;
  }

  return (
    <section aria-label={heading ?? 'Featured dispatches'}>
      {heading && (
        <div className="mb-4 flex items-center justify-between border-b border-[#66001F]/25 pb-2">
          <h2 className="font-editorial text-xl font-semibold text-[#231115]">{heading}</h2>
          <span className="font-mono text-xs tabular-nums text-[#5C3A41]">
            {articles.length} {articles.length === 1 ? 'report' : 'reports'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {articles.map((article) => {
          const showPhoto = Boolean(article.imageUrl) && article.imageUrl !== excludeImageUrl;
          return (
            <article
              key={article.id}
              className={`group flex flex-col ${
                showPhoto
                  ? 'border-b border-[#66001F]/20 pb-5 sm:border-b-0 sm:pb-0'
                  : 'rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/45 p-5 sm:col-span-2 lg:col-span-3'
              }`}
            >
              {showPhoto && (
                <button
                  type="button"
                  onClick={() => onOpenArticle(article)}
                  className="relative block aspect-[16/10] w-full overflow-hidden rounded-sm border border-[#66001F]/15 bg-[#FFD8BE]/40 text-left sm:aspect-[4/3]"
                  aria-label={`Read story: ${article.title}`}
                >
                  <EditorialImage
                    src={article.imageUrl}
                    alt={article.imageAlt}
                    fallbackLabel={CATEGORY_LABEL_MAP[article.category]}
                    className="h-full w-full transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />
                </button>
              )}

              <div className={`${showPhoto ? 'mt-2.5' : ''} flex items-center gap-1.5 text-xs text-[#5C3A41]`}>
                <span className="font-semibold text-[#66001F]">
                  {CATEGORY_LABEL_MAP[article.category]}
                </span>
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
                <span className="font-mono tabular-nums">{article.timeAgo}</span>
              </div>

              <h3 className="mt-1.5 font-editorial text-[1.15rem] font-semibold leading-snug text-[#231115]">
                <button
                  type="button"
                  onClick={() => onOpenArticle(article)}
                  className="text-left transition-colors hover:text-[#66001F]"
                >
                  {article.title}
                </button>
              </h3>

              <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#4F3238]">
                {article.summary}
              </p>

              <div className="mt-auto pt-3 text-xs text-[#5C3A41]">
                <span>{article.author}</span>
                <span aria-hidden="true" className="mx-1.5 opacity-50">
                  ·
                </span>
                <span>{getReadingMinutesLabel(article.readMinutes)}</span>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
