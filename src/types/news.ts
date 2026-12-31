export enum CategoryCode {
  Headlines = 'HL',
  GlobalAffairs = 'GA',
  MarketWatch = 'MW',
  AiAndTech = 'AI',
  Economy = 'EC',
  Culture = 'CL',
  Health = 'HM',
  Trade = 'IT',
}

export interface CategoryDefinition {
  code: CategoryCode;
  label: string;
  description: string;
}

export type ArticleStatus = 'draft' | 'published';

export interface ArticleImageItem {
  url: string;
  caption: string;
  alt?: string;
}

export interface Article {
  id: string;
  slug: string;
  category: Exclude<CategoryCode, CategoryCode.Headlines>;
  title: string;
  deck: string;
  summary: string;
  author: string;
  bureau: string;
  publishedAt: string;
  publishedIsoDate?: string;
  timeAgo: string;
  readMinutes: number;
  imageUrl?: string;
  imageAlt: string;
  imageCaption: string;
  additionalImages?: ArticleImageItem[];
  pullQuote: string;
  body: string[];
  sourceUrl?: string;
  seoTitle?: string;
  seoDescription?: string;
  placement?: 'hero' | 'secondary' | 'spotlight' | 'wire';
  spotlightOrder?: number;
  status?: ArticleStatus;
  isCustom?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FrontPageSlots {
  hero: Article | null;
  secondary: Article[];
  spotlights: Article[];
  wire: Article[];
  archive: Article[];
}

