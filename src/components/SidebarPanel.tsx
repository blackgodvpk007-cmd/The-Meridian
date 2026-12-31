import type { Article } from '../types/news';
import { CATEGORY_LABEL_MAP, getReadingMinutesLabel } from '../utils/newsLogic';
import { EditorialImage } from './EditorialImage';

interface SidebarPanelProps {
  spotlights: Article[];
  activeSpotlightIndex: number;
  onSelectSpotlight: (index: number) => void;
  wireArticles: Article[];
  onOpenArticle: (article: Article) => void;
}

export function SidebarPanel({
  spotlights,
  activeSpotlightIndex,
  onSelectSpotlight,
  wireArticles,
  onOpenArticle,
}: SidebarPanelProps) {
  const safeIndex =
    spotlights.length > 0 ? Math.min(activeSpotlightIndex, spotlights.length - 1) : 0;
  const currentSpotlight = spotlights[safeIndex];

  return (
    <aside
      aria-label="Editor's spotlight and latest wire"
      className="flex flex-col rounded-sm border border-[#66001F]/20 bg-[#FFD8BE] p-5"
    >
      {/* Top Spotlight Image ("Pic" in sketch) */}
      {currentSpotlight && (
        <div>
          <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-[#66001F]">
            <span>Editor’s Briefing</span>
            <span className="font-mono tabular-nums text-[#5C3A41]">
              {safeIndex + 1} / {spotlights.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpenArticle(currentSpotlight)}
            className="group relative block aspect-[16/10] w-full overflow-hidden rounded-sm border border-[#66001F]/20 bg-[#66001F]/10 text-left"
            aria-label={`Read spotlight briefing: ${currentSpotlight.title}`}
          >
            <EditorialImage
              src={currentSpotlight.imageUrl}
              alt={currentSpotlight.imageAlt}
              fallbackLabel={currentSpotlight.title}
              className="h-full w-full transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          </button>

          {/* Three interactive square thumbnails (the 3 small boxes below Pic in sketch) */}
          <div
            role="tablist"
            aria-label="Select editor's spotlight story"
            className="mt-3 grid grid-cols-3 gap-2.5"
          >
            {spotlights.map((item, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-label={`Show briefing ${idx + 1}: ${item.title}`}
                  onClick={() => onSelectSpotlight(idx)}
                  className={`relative aspect-square overflow-hidden rounded-sm border-2 transition-all ${
                    isSelected
                      ? 'border-[#66001F] opacity-100'
                      : 'border-transparent opacity-65 hover:border-[#66001F]/40 hover:opacity-100'
                  }`}
                >
                  <EditorialImage
                    src={item.imageUrl}
                    alt={item.imageAlt}
                    fallbackLabel={CATEGORY_LABEL_MAP[item.category]}
                    className="h-full w-full"
                  />
                </button>
              );
            })}
          </div>

          <div className="mt-3.5 border-b border-[#66001F]/25 pb-4">
            <div className="flex items-center justify-between gap-2 text-xs text-[#5C3A41]">
              <span className="font-semibold text-[#66001F]">
                {CATEGORY_LABEL_MAP[currentSpotlight.category]}
              </span>
              <span className="font-mono tabular-nums">{currentSpotlight.timeAgo}</span>
            </div>
            <h2 className="mt-1.5 font-editorial text-lg font-bold leading-snug text-[#231115]">
              <button
                type="button"
                onClick={() => onOpenArticle(currentSpotlight)}
                className="text-left transition-colors hover:text-[#66001F]"
              >
                {currentSpotlight.title}
              </button>
            </h2>
            <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[#4F3238]">
              {currentSpotlight.summary}
            </p>
            <div className="mt-2.5 flex items-center">
              <button
                type="button"
                onClick={() => onOpenArticle(currentSpotlight)}
                className="text-xs font-semibold text-[#66001F] underline underline-offset-4 hover:text-[#490016]"
              >
                Read briefing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stacked Latest Wire Headlines (dashed rows in sketch) */}
      <div className="mt-4 flex-1">
        <h3 className="mb-2 text-xs font-bold tracking-wide text-[#66001F]">Latest Wire</h3>
        <ul className="divide-y divide-[#66001F]/18">
          {wireArticles.map((item) => (
            <li key={item.id} className="py-3 first:pt-1 last:pb-0">
              <button
                type="button"
                onClick={() => onOpenArticle(item)}
                className="group block w-full text-left"
              >
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#5C3A41]">
                  <span className="font-semibold text-[#66001F]">
                    {CATEGORY_LABEL_MAP[item.category]}
                  </span>
                  <span aria-hidden="true" className="opacity-50">
                    ·
                  </span>
                  <span className="font-mono tabular-nums">{item.timeAgo}</span>
                  <span aria-hidden="true" className="opacity-50">
                    ·
                  </span>
                  <span>{getReadingMinutesLabel(item.readMinutes)}</span>
                </div>
                <p className="mt-1 font-editorial text-[15px] font-semibold leading-snug text-[#231115] transition-colors group-hover:text-[#66001F]">
                  {item.title}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
