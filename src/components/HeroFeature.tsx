import type { Article } from '../types/news';
import { CATEGORY_LABEL_MAP, getReadingMinutesLabel } from '../utils/newsLogic';
import { EditorialImage } from './EditorialImage';

interface HeroFeatureProps {
  article: Article;
  onOpenArticle: (article: Article) => void;
}

export function HeroFeature({
  article,
  onOpenArticle,
}: HeroFeatureProps) {
  return (
    <article className="group relative overflow-hidden rounded-sm border border-[#66001F]/20 bg-[#231115]">
      <button
        type="button"
        onClick={() => onOpenArticle(article)}
        className="relative block w-full text-left focus-visible:outline-offset-[-4px]"
        aria-label={`Read lead story: ${article.title}`}
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden sm:aspect-[16/9] lg:aspect-[2.75/1]">
          <EditorialImage
            src={article.imageUrl}
            alt={article.imageAlt}
            fallbackLabel={article.title}
            priority
            className="h-full w-full transition-transform duration-500 ease-out group-hover:scale-[1.02]"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#1a050b]/95 via-[#1a050b]/55 to-[#1a050b]/15"
          />

          <div className="absolute inset-x-0 bottom-0 p-4 sm:p-7 lg:p-8">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] font-medium tracking-wide text-[#FFD8BE] sm:gap-x-2 sm:text-xs">
              <span>{CATEGORY_LABEL_MAP[article.category]}</span>
              <span aria-hidden="true" className="opacity-60">
                ·
              </span>
              <span>{article.bureau}</span>
              <span aria-hidden="true" className="opacity-60">
                ·
              </span>
              <span className="font-mono tabular-nums">{article.timeAgo}</span>
              <span aria-hidden="true" className="hidden opacity-60 sm:inline">
                ·
              </span>
              <span className="hidden sm:inline">{getReadingMinutesLabel(article.readMinutes)}</span>
            </div>

            <h1 className="mt-2 max-w-3xl font-editorial text-[clamp(1.45rem,3vw,2.5rem)] font-bold leading-[1.12] text-[#FFEEDD] sm:mt-2.5">
              {article.title}
            </h1>

            <p className="mt-2 hidden max-w-2xl text-sm leading-relaxed text-[#FFEEDD]/85 sm:block sm:text-[15px]">
              {article.deck}
            </p>

            <div className="mt-2.5 flex items-center gap-3 text-xs font-medium text-[#FFD8BE]/90 sm:mt-3">
              <span>By {article.author}</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span className="underline decoration-[#FFD8BE]/60 underline-offset-4 transition-colors group-hover:text-[#FFEEDD] group-hover:decoration-[#FFEEDD]">
                Read full report
              </span>
            </div>
          </div>
        </div>
      </button>
    </article>
  );
}
