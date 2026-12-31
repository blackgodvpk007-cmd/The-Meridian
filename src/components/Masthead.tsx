import { Search, X } from 'lucide-react';
import { CategoryCode, type CategoryDefinition } from '../types/news';

interface MastheadProps {
  categories: CategoryDefinition[];
  activeCategory: CategoryCode;
  onSelectCategory: (code: CategoryCode) => void;
  searchOpen: boolean;
  searchQuery: string;
  onToggleSearch: () => void;
  onSearchChange: (value: string) => void;
}

export function Masthead({
  categories,
  activeCategory,
  onSelectCategory,
  searchOpen,
  searchQuery,
  onToggleSearch,
  onSearchChange,
}: MastheadProps) {
  return (
    <header className="w-full bg-[#FFEEDD]">
      {/* Top Masthead Band (#FFEEDD) */}
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8 lg:py-4">
        <div className="hidden min-w-[170px] text-xs font-medium tracking-wide text-[#5C3A41] md:block">
          <span className="font-mono tabular-nums">Dec 24, 2026</span>
        </div>

        <div className="flex flex-1 flex-col items-start md:items-center">
          <button
            type="button"
            onClick={() => onSelectCategory(CategoryCode.Headlines)}
            className="font-editorial text-left text-[clamp(1.85rem,4.4vw,3.35rem)] font-bold leading-none tracking-[-0.02em] text-[#231115] transition-colors hover:text-[#66001F] whitespace-nowrap shrink-0 md:text-center"
            aria-label="The Meridian — return to front page headlines"
          >
            The Meridian
          </button>
          <span className="mt-1 text-[11px] tracking-wide text-[#5C3A41] md:hidden">
            Dec 24, 2026 · International Edition
          </span>
        </div>

        <div className="flex min-w-fit items-center justify-end gap-2 sm:min-w-[170px] sm:gap-3">
          <button
            type="button"
            onClick={onToggleSearch}
            aria-label={searchOpen ? 'Close search bar' : 'Search articles'}
            aria-expanded={searchOpen}
            className="inline-flex h-10 items-center gap-2 rounded-md border border-[#66001F]/25 bg-transparent px-3 text-xs font-semibold text-[#231115] transition-colors hover:border-[#66001F] hover:bg-[#FFD8BE]/60 whitespace-nowrap shrink-0"
          >
            {searchOpen ? (
              <X className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
            ) : (
              <Search className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{searchOpen ? 'Close' : 'Search'}</span>
          </button>
        </div>
      </div>

      {/* Category Navigation Bar (#66001F) — Faithful to Whiteboard Sketch */}
      <nav
        aria-label="News categories"
        className="w-full border-y border-[#490016] bg-[#66001F] text-[#FFEEDD]"
      >
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="no-scrollbar flex w-full items-center justify-start overflow-x-auto py-2 lg:justify-center">
            {categories.map((cat, index) => {
              const isActive = activeCategory === cat.code;
              return (
                <div key={cat.code} className="flex items-center shrink-0">
                  {index > 0 && (
                    <span
                      aria-hidden="true"
                      className="mx-2.5 select-none text-xs text-[#FFEEDD]/35 sm:mx-3.5 sm:text-sm lg:mx-4"
                    >
                      |
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectCategory(cat.code)}
                    title={cat.label}
                    aria-label={cat.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group relative inline-flex min-h-[34px] items-center px-1 py-1 text-sm font-medium tracking-normal transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'text-[#FFD8BE]'
                        : 'text-[#FFEEDD]/85 hover:text-[#FFEEDD]'
                    }`}
                  >
                    <span
                      className={`border-b-2 pb-0.5 transition-colors ${
                        isActive
                          ? 'border-[#FFD8BE] font-semibold text-[#FFD8BE]'
                          : 'border-transparent group-hover:border-[#FFEEDD]/70'
                      }`}
                    >
                      {cat.label}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Collapsible Editorial Search Bar */}
      {searchOpen && (
        <div className="border-b border-[#66001F]/20 bg-[#FFD8BE]/70">
          <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <Search className="h-4 w-4 shrink-0 text-[#66001F]" aria-hidden="true" />
            <label htmlFor="meridian-search-input" className="sr-only">
              Search headlines, bureaus, and topics
            </label>
            <input
              id="meridian-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search headlines, reporters, bureaus, or topics (e.g. Kyoto, bond, maritime)…"
              autoFocus
              className="w-full bg-transparent text-sm text-[#231115] placeholder:text-[#5C3A41]/80 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="text-xs font-semibold text-[#66001F] underline underline-offset-4 hover:text-[#490016] whitespace-nowrap shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
