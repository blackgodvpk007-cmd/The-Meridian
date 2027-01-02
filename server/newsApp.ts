import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { resolveDateRange } from '../src/utils/analyticsLogic';
import {
  fetchAnalyticsReport,
  Ga4ServiceError,
  getPublicGa4MeasurementId,
  getPublicGa4StreamId,
  getPublicGtmContainerId,
} from './analyticsService';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

interface StoredAuth {
  salt: string;
  hash: string;
  createdAt?: string;
}

export interface ArticleImageItem {
  url: string;
  caption: string;
  alt?: string;
}

export interface StoredArticle {
  id: string;
  slug: string;
  category: string;
  title: string;
  deck: string;
  summary: string;
  author: string;
  bureau: string;
  publishedIsoDate: string;
  publishedAt: string;
  timeAgo: string;
  readMinutes: number;
  imageUrl?: string;
  imageAlt: string;
  imageCaption: string;
  additionalImages: ArticleImageItem[];
  pullQuote: string;
  body: string[];
  sourceUrl?: string;
  seoTitle?: string;
  seoDescription?: string;
  placement: string;
  status: 'draft' | 'published';
  isCustom: true;
  createdAt: string;
  updatedAt: string;
}

const COLLECTION_NAME = 'news_articles';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const AUTH_FILE = path.join(DATA_DIR, 'publisher-auth.json');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIN_ACCESS_KEY_LENGTH = 10;

const ALLOWED_CATEGORIES = new Set(['GA', 'MW', 'AI', 'EC', 'CL', 'HM', 'IT']);
const ALLOWED_PLACEMENTS = new Set(['hero', 'secondary', 'spotlight', 'wire']);

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const EXTENSION_CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function readFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let fileConfig: Partial<FirebaseAppletConfig> = {};
  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
    } catch {
      fileConfig = {};
    }
  }
  const projectId = (process.env.FIREBASE_PROJECT_ID || fileConfig.projectId || '').trim();
  const firestoreDatabaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    fileConfig.firestoreDatabaseId ||
    '(default)'
  ).trim();
  const storageBucket = (process.env.FIREBASE_STORAGE_BUCKET || fileConfig.storageBucket || '').trim();
  return { projectId, firestoreDatabaseId, storageBucket };
}

let cachedDb: Firestore | null = null;

function getFirebaseServiceAccountCredential() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return cert({
        projectId: parsed.project_id,
        clientEmail: parsed.client_email,
        privateKey: parsed.private_key.replace(/\\n/g, '\n'),
      });
    }
    return null;
  } catch {
    return null;
  }
}

function getAdminApp() {
  const cfg = readFirebaseConfig();
  if (!cfg.projectId || cfg.projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is missing in firebase-applet-config.json.');
  }
  const credential = getFirebaseServiceAccountCredential();
  return getApps().length
    ? getApp()
    : initializeApp({
        projectId: cfg.projectId,
        ...(credential ? { credential } : {}),
        ...(cfg.storageBucket ? { storageBucket: cfg.storageBucket } : {}),
      });
}

function getAdminDb(): Firestore {
  if (cachedDb) {
    return cachedDb;
  }
  const cfg = readFirebaseConfig();
  const app = getAdminApp();
  cachedDb =
    cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
      ? getFirestore(app, cfg.firestoreDatabaseId)
      : getFirestore(app);
  return cachedDb;
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number | string; message?: string };
  return (
    e.code === 7 ||
    e.code === 'PERMISSION_DENIED' ||
    e.code === 'permission-denied' ||
    (typeof e.message === 'string' &&
      (e.message.includes('PERMISSION_DENIED') || e.message.includes('Missing or insufficient permissions')))
  );
}

function respondWithFirestoreError(res: Response, err: unknown, fallbackMessage: string): void {
  if (isPermissionDeniedError(err)) {
    res.status(503).json({
      error:
        'Firestore access denied for the server service account. Grant roles/datastore.user on your Firebase project and retry.',
    });
    return;
  }
  console.error('Firestore API error:', err instanceof Error ? err.message : String(err));
  res.status(500).json({ error: fallbackMessage });
}

function isNetlifyRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function ensureLocalDirs(): void {
  if (isNetlifyRuntime()) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function getEnvAccessKey(): string {
  const value = process.env.PUBLISH_ACCESS_KEY;
  return typeof value === 'string' ? value.trim() : '';
}

function readStoredAuth(): StoredAuth | null {
  if (isNetlifyRuntime()) return null;
  ensureLocalDirs();
  if (!fs.existsSync(AUTH_FILE)) {
    return null;
  }
  try {
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAuth> | null;
    if (
      parsed &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.salt.length > 0 &&
      parsed.hash.length > 0
    ) {
      return { salt: parsed.salt, hash: parsed.hash };
    }
    return null;
  } catch {
    return null;
  }
}

function hashKeyWithScrypt(secret: string, saltHex: string): Buffer {
  return crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), 64);
}

function verifyKeyAgainstEnv(candidate: string, envKey: string): boolean {
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envKey, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function verifyKeyAgainstStored(candidate: string, stored: StoredAuth): boolean {
  const derived = hashKeyWithScrypt(candidate, stored.salt);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

// Fallback random secret strictly in memory when neither SESSION_SECRET nor PUBLISH_ACCESS_KEY is configured
const EPHEMERAL_SECRET = crypto.randomBytes(32);

function getTokenSigningSecret(): Buffer {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) {
    return crypto.createHash('sha256').update(explicit, 'utf8').digest();
  }
  const envKey = getEnvAccessKey();
  if (envKey) {
    return crypto
      .createHmac('sha256', envKey)
      .update('the-meridian-session-signing-v1', 'utf8')
      .digest();
  }
  return EPHEMERAL_SECRET;
}

// In-memory revocation list (warm instances) and failed-attempt tracker
const revokedTokens = new Map<string, number>();
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function pruneRevokedTokens(): void {
  const now = Date.now();
  for (const [token, expiresAt] of revokedTokens.entries()) {
    if (expiresAt <= now) {
      revokedTokens.delete(token);
    }
  }
}

function createSessionToken(): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `${expiresAt}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', getTokenSigningSecret())
    .update(payload, 'utf8')
    .digest('base64url');
  return `${payload}.${sig}`;
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function isTokenValid(token: string | null): boolean {
  if (!token) return false;
  pruneRevokedTokens();
  if (revokedTokens.has(token)) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [expRaw, nonce, sig] = parts;
  if (!/^\d+$/.test(expRaw) || !/^[a-f0-9]{32}$/.test(nonce) || !sig) {
    return false;
  }
  const expiresAt = Number(expRaw);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return false;
  }
  const expectedSig = crypto
    .createHmac('sha256', getTokenSigningSecret())
    .update(`${expRaw}.${nonce}`, 'utf8')
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function getClientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    authAttempts.delete(clientKey);
    return false;
  }
  return entry.count >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedAttempt(clientKey: string): void {
  const now = Date.now();
  const entry = authAttempts.get(clientKey);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearAttempts(clientKey: string): void {
  authAttempts.delete(clientKey);
}

function requirePublisherAuth(req: Request, res: Response, next: NextFunction): void {
  const token = getBearerToken(req);
  if (!isTokenValid(token)) {
    res.status(401).json({ error: 'Unauthorized. Please unlock the publishing studio.' });
    return;
  }
  next();
}

function isValidDocId(id: string): boolean {
  return typeof id === 'string' && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function isSafeExternalUrl(raw: unknown): boolean {
  if (!raw || typeof raw !== 'string') return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeImageUrl(raw: unknown): boolean {
  if (!raw || typeof raw !== 'string') return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/api/uploads/') || trimmed.startsWith('/src/assets/')) {
    return !trimmed.includes('..');
  }
  return isSafeExternalUrl(trimmed);
}

function matchesImageMagicBytes(buffer: Buffer, mime: string): boolean {
  if (buffer.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mime === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mime === 'image/gif') {
    return buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38;
  }
  if (mime === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function slugify(value: unknown): string {
  const cleaned = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || `report-${Date.now()}`;
}

function formatDisplayDate(isoDate: unknown): string {
  if (!isoDate || typeof isoDate !== 'string') {
    return formatDisplayDate(new Date().toISOString().slice(0, 10));
  }
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function estimateReadMinutes(paragraphs: string[]): number {
  const wordCount = paragraphs.join(' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(wordCount / 210));
}

function normalizeAdditionalImages(rawList: unknown): ArticleImageItem[] {
  if (!Array.isArray(rawList)) return [];
  const cleaned: ArticleImageItem[] = [];
  for (const item of rawList.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const url = typeof record.url === 'string' ? record.url.trim() : '';
    if (!url || !isSafeImageUrl(url)) continue;
    const caption = typeof record.caption === 'string' ? record.caption.trim().slice(0, 300) : '';
    const alt =
      typeof record.alt === 'string' && record.alt.trim()
        ? record.alt.trim().slice(0, 220)
        : caption || 'Article photograph';
    cleaned.push({ url, caption, alt });
  }
  return cleaned;
}

function stripUndefinedFields(doc: StoredArticle): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc)) {
    if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function sanitizeArticlePayload(
  rawPayload: unknown,
  existingArticles: StoredArticle[],
  currentId: string | null,
): { article?: StoredArticle; error?: string } {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return { error: 'Invalid article payload.' };
  }
  const payload = rawPayload as Record<string, unknown>;

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const deck = typeof payload.deck === 'string' ? payload.deck.trim() : '';
  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
  const author = typeof payload.author === 'string' ? payload.author.trim() : '';
  const bureau =
    typeof payload.bureau === 'string' && payload.bureau.trim()
      ? payload.bureau.trim().slice(0, 80)
      : 'International Desk';
  const category = typeof payload.category === 'string' ? payload.category.trim() : '';
  const status: 'draft' | 'published' = payload.status === 'published' ? 'published' : 'draft';
  const placement =
    typeof payload.placement === 'string' && ALLOWED_PLACEMENTS.has(payload.placement)
      ? payload.placement
      : 'wire';
  const imageUrl = typeof payload.imageUrl === 'string' ? payload.imageUrl.trim() : '';
  const imageCaption =
    typeof payload.imageCaption === 'string' ? payload.imageCaption.trim().slice(0, 300) : '';
  const imageAlt =
    typeof payload.imageAlt === 'string' && payload.imageAlt.trim()
      ? payload.imageAlt.trim().slice(0, 220)
      : imageCaption || title;
  const pullQuote =
    typeof payload.pullQuote === 'string' ? payload.pullQuote.trim().slice(0, 360) : '';
  const sourceUrl = typeof payload.sourceUrl === 'string' ? payload.sourceUrl.trim() : '';
  const seoTitle = typeof payload.seoTitle === 'string' ? payload.seoTitle.trim().slice(0, 120) : '';
  const seoDescription =
    typeof payload.seoDescription === 'string' ? payload.seoDescription.trim().slice(0, 260) : '';
  const publishedIsoDate =
    typeof payload.publishedIsoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.publishedIsoDate)
      ? payload.publishedIsoDate
      : new Date().toISOString().slice(0, 10);

  const rawBody: unknown[] = Array.isArray(payload.body)
    ? payload.body
    : typeof payload.body === 'string'
      ? payload.body.split(/\n{2,}/)
      : [];
  const body = rawBody
    .map((p: unknown) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .slice(0, 120);

  if (!title) {
    return { error: 'Headline is required.' };
  }
  if (!ALLOWED_CATEGORIES.has(category)) {
    return { error: 'Please select a valid category.' };
  }
  if (status === 'published') {
    if (!deck) return { error: 'Subtitle is required to publish.' };
    if (!summary) return { error: 'Short description is required to publish.' };
    if (body.length === 0) return { error: 'Full article content is required to publish.' };
    if (!author) return { error: 'Reporter/author name is required to publish.' };
  }
  if (!isSafeImageUrl(imageUrl)) {
    return { error: 'Featured image URL must use https://, http://, or an uploaded image.' };
  }
  if (!isSafeExternalUrl(sourceUrl)) {
    return { error: 'Original source URL must start with https:// or http://.' };
  }

  const additionalImages = normalizeAdditionalImages(payload.additionalImages);

  const baseSlug = slugify(payload.slug || title);
  let slug = baseSlug;
  let counter = 2;
  const takenSlugs = new Set(
    existingArticles.filter((a) => a.id !== currentId).map((a) => a.slug),
  );
  while (takenSlugs.has(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }

  const nowIso = new Date().toISOString();
  const existing = currentId ? existingArticles.find((a) => a.id === currentId) : null;

  const article: StoredArticle = {
    id: existing ? existing.id : `pub-${crypto.randomUUID().slice(0, 12)}`,
    slug,
    category,
    title: title.slice(0, 180),
    deck: deck.slice(0, 420) || summary.slice(0, 260) || title.slice(0, 180),
    summary: summary.slice(0, 260) || deck.slice(0, 220) || title.slice(0, 180),
    author: author.slice(0, 100) || 'The Meridian Desk',
    bureau,
    publishedIsoDate,
    publishedAt: formatDisplayDate(publishedIsoDate),
    timeAgo: 'Just now',
    readMinutes: estimateReadMinutes(body.length > 0 ? body : [deck, summary]),
    imageUrl: imageUrl ? imageUrl.slice(0, 1000) : undefined,
    imageAlt,
    imageCaption,
    additionalImages,
    pullQuote: pullQuote || summary.slice(0, 200) || title.slice(0, 180),
    body: body.length > 0 ? body : ['Draft in progress.'],
    sourceUrl: sourceUrl ? sourceUrl.slice(0, 1000) : undefined,
    seoTitle: seoTitle || undefined,
    seoDescription: seoDescription || undefined,
    placement,
    status,
    isCustom: true,
    createdAt: existing ? existing.createdAt : nowIso,
    updatedAt: nowIso,
  };

  return { article };
}

function formatRelativeTime(isoTimestamp: string): string {
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) return 'Recently';
  const diffSeconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSeconds < 60) return 'Just now';
  const minutes = Math.floor(diffSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

function toPublicArticle(article: StoredArticle): StoredArticle {
  return {
    ...article,
    timeAgo: formatRelativeTime(article.updatedAt || article.createdAt),
  };
}

function extractUploadedFilename(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/api/uploads/')) return null;
  const name = url.slice('/api/uploads/'.length);
  if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(name)) return null;
  return name;
}

function collectArticleUploadUrls(article: StoredArticle): string[] {
  const urls: string[] = [];
  if (article.imageUrl) urls.push(article.imageUrl);
  if (Array.isArray(article.additionalImages)) {
    for (const extra of article.additionalImages) {
      if (extra?.url) urls.push(extra.url);
    }
  }
  return urls;
}

function removeOrphanedLocalUploads(removedUrls: string[], remainingArticles: StoredArticle[]): void {
  if (isNetlifyRuntime()) return;
  const stillReferenced = new Set<string>();
  for (const article of remainingArticles) {
    const heroName = extractUploadedFilename(article.imageUrl);
    if (heroName) stillReferenced.add(heroName);
    if (Array.isArray(article.additionalImages)) {
      for (const extra of article.additionalImages) {
        const extraName = extractUploadedFilename(extra?.url);
        if (extraName) stillReferenced.add(extraName);
      }
    }
  }
  for (const url of removedUrls) {
    const filename = extractUploadedFilename(url);
    if (!filename || stillReferenced.has(filename)) continue;
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) continue;
    try {
      if (fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    } catch {
      // Ignore cleanup failures
    }
  }
}

export function createNewsApiApp() {
  ensureLocalDirs();
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Serve local preview uploads safely confined to data/uploads
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]+\.(jpg|jpeg|png|webp|gif)$/i.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', EXTENSION_CONTENT_TYPES[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // Public: list published articles from Firestore news_articles (drafts strictly hidden)
  app.get('/api/articles', async (_req: Request, res: Response) => {
    try {
      const snap = await getAdminDb()
        .collection(COLLECTION_NAME)
        .where('status', '==', 'published')
        .limit(50)
        .get();

      const published = snap.docs
        .map((docSnap) => ({ ...(docSnap.data() as StoredArticle), id: docSnap.id }))
        .sort((a, b) => {
          const dateCompare = String(b.publishedIsoDate || '').localeCompare(
            String(a.publishedIsoDate || ''),
          );
          if (dateCompare !== 0) return dateCompare;
          return String(b.updatedAt || b.createdAt || '').localeCompare(
            String(a.updatedAt || a.createdAt || ''),
          );
        })
        .map(toPublicArticle);

      res.json({ articles: published });
    } catch (err) {
      respondWithFirestoreError(res, err, 'Could not load published articles from Firestore.');
    }
  });

  // Publisher auth status (never leaks key or hash)
  app.get('/api/publish/status', (req: Request, res: Response) => {
    const envKey = getEnvAccessKey();
    const storedAuth = readStoredAuth();
    const configured = envKey.length > 0 || storedAuth !== null;
    const token = getBearerToken(req);
    res.json({
      configured,
      needsSetup: !isNetlifyRuntime() && !configured,
      authenticated: isTokenValid(token),
      usesEnvKey: envKey.length > 0,
    });
  });

  // First-run owner key setup (disabled when PUBLISH_ACCESS_KEY is set or running in serverless hosting)
  app.post('/api/publish/setup', (req: Request, res: Response) => {
    if (isNetlifyRuntime()) {
      res.status(403).json({
        error: 'Configure PUBLISH_ACCESS_KEY in your Vercel or Netlify environment variables.',
      });
      return;
    }
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
      return;
    }
    if (getEnvAccessKey().length > 0 || readStoredAuth() !== null) {
      res.status(409).json({ error: 'Owner access key is already configured.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawKey = typeof body?.accessKey === 'string' ? body.accessKey.trim() : '';
    if (rawKey.length < MIN_ACCESS_KEY_LENGTH) {
      recordFailedAttempt(clientKey);
      res.status(400).json({
        error: `Access key must be at least ${MIN_ACCESS_KEY_LENGTH} characters long.`,
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashKeyWithScrypt(rawKey, salt).toString('hex');
    ensureLocalDirs();
    const tempPath = `${AUTH_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(
      tempPath,
      JSON.stringify({ salt, hash, createdAt: new Date().toISOString() }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );
    fs.renameSync(tempPath, AUTH_FILE);
    clearAttempts(clientKey);

    res.status(201).json({ token: createSessionToken() });
  });

  // Verify owner access key and issue HMAC-signed Bearer session token
  app.post('/api/publish/auth', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const candidate = typeof body?.accessKey === 'string' ? body.accessKey.trim() : '';
    if (!candidate) {
      res.status(400).json({ error: 'Please enter the owner access key.' });
      return;
    }

    const envKey = getEnvAccessKey();
    const storedAuth = readStoredAuth();

    if (envKey.length === 0 && !storedAuth) {
      res.status(409).json({
        error: isNetlifyRuntime()
          ? 'The owner access key is not active on this deploy. Set PUBLISH_ACCESS_KEY in your Vercel or Netlify environment variables, then trigger a new deploy.'
          : 'PUBLISH_ACCESS_KEY is not configured yet on the server.',
      });
      return;
    }

    const valid =
      envKey.length > 0
        ? verifyKeyAgainstEnv(candidate, envKey)
        : verifyKeyAgainstStored(candidate, storedAuth as StoredAuth);

    if (!valid) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Invalid owner access key.' });
      return;
    }

    clearAttempts(clientKey);
    res.json({ token: createSessionToken() });
  });

  // Revoke session token on current instance
  app.post('/api/publish/logout', (req: Request, res: Response) => {
    const token = getBearerToken(req);
    if (token) {
      revokedTokens.set(token, Date.now() + SESSION_TTL_MS);
    }
    res.json({ ok: true });
  });

  // Public (key removed per owner request): list all managed articles (drafts + published) from news_articles
  app.get('/api/publish/articles', async (_req: Request, res: Response) => {
    try {
      const snap = await getAdminDb().collection(COLLECTION_NAME).limit(100).get();
      const all = snap.docs
        .map((docSnap) => ({ ...(docSnap.data() as StoredArticle), id: docSnap.id }))
        .sort((a, b) =>
          String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')),
        )
        .map(toPublicArticle);
      res.json({ articles: all });
    } catch (err) {
      respondWithFirestoreError(res, err, 'Could not load articles from Firestore.');
    }
  });

  // Public (key removed per owner request): upload validated image (Firebase Storage when available, local uploads on non-serverless Express)
  app.post('/api/publish/uploads', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : '';
    const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, WebP, or GIF image uploads are supported.' });
      return;
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');

    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      res.status(400).json({ error: 'Image must be smaller than 5 MB.' });
      return;
    }
    if (!matchesImageMagicBytes(buffer, mime)) {
      res.status(400).json({ error: 'Uploaded file does not match a valid image format.' });
      return;
    }

    const ext = ALLOWED_MIME_EXTENSIONS[mime];
    const filename = `${crypto.randomUUID()}${ext}`;
    const cfg = readFirebaseConfig();

    // Try Firebase Storage first so images persist cleanly across Netlify redeploys
    if (cfg.storageBucket) {
      try {
        const bucket = getStorage(getAdminApp()).bucket(cfg.storageBucket);
        const objectPath = `news-images/${filename}`;
        const file = bucket.file(objectPath);
        await file.save(buffer, {
          metadata: {
            contentType: mime,
            cacheControl: 'public, max-age=31536000, immutable',
          },
          public: true,
        });
        const publicUrl = `https://storage.googleapis.com/${cfg.storageBucket}/${objectPath}`;
        res.status(201).json({ url: publicUrl });
        return;
      } catch {
        // Fall through to local preview storage only on non-Netlify Express servers
      }
    }

    if (isNetlifyRuntime()) {
      res.status(503).json({
        error:
          'Image upload storage is not configured for serverless hosting yet. Paste an https:// image URL or grant Firebase Storage access.',
      });
      return;
    }

    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Forbidden path.' });
      return;
    }
    ensureLocalDirs();
    fs.writeFileSync(resolved, buffer);
    res.status(201).json({ url: `/api/uploads/${filename}` });
  });

  // Public (key removed per owner request): create new article in Firestore news_articles
  app.post('/api/publish/articles', async (req: Request, res: Response) => {
    try {
      const db = getAdminDb();
      const existingSnap = await db.collection(COLLECTION_NAME).limit(200).get();
      const existingArticles = existingSnap.docs.map((d) => ({
        ...(d.data() as StoredArticle),
        id: d.id,
      }));
      const { article, error } = sanitizeArticlePayload(req.body, existingArticles, null);
      if (error || !article) {
        res.status(400).json({ error: error || 'Invalid article.' });
        return;
      }

      await db.collection(COLLECTION_NAME).doc(article.id).set(stripUndefinedFields(article));
      res.status(201).json({ article: toPublicArticle(article) });
    } catch (err) {
      respondWithFirestoreError(res, err, 'Could not save article to Firestore.');
    }
  });

  // Public (key removed per owner request): update existing article in Firestore news_articles
  app.put('/api/publish/articles/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!isValidDocId(id)) {
      res.status(400).json({ error: 'Invalid article ID.' });
      return;
    }
    try {
      const db = getAdminDb();
      const docRef = db.collection(COLLECTION_NAME).doc(id);
      const targetSnap = await docRef.get();
      if (!targetSnap.exists) {
        res.status(404).json({ error: 'Article not found.' });
        return;
      }

      const previousUrls = collectArticleUploadUrls(targetSnap.data() as StoredArticle);
      const existingSnap = await db.collection(COLLECTION_NAME).limit(200).get();
      const existingArticles = existingSnap.docs.map((d) => ({
        ...(d.data() as StoredArticle),
        id: d.id,
      }));
      const { article, error } = sanitizeArticlePayload(req.body, existingArticles, id);
      if (error || !article) {
        res.status(400).json({ error: error || 'Invalid article.' });
        return;
      }

      await docRef.set(stripUndefinedFields(article));

      const nextUrls = new Set(collectArticleUploadUrls(article));
      const removedUrls = previousUrls.filter((u) => !nextUrls.has(u));
      if (removedUrls.length > 0) {
        const updatedList = existingArticles.map((a) => (a.id === id ? article : a));
        removeOrphanedLocalUploads(removedUrls, updatedList);
      }

      res.json({ article: toPublicArticle(article) });
    } catch (err) {
      respondWithFirestoreError(res, err, 'Could not update article in Firestore.');
    }
  });

  // Public (key removed per owner request): delete article from Firestore news_articles
  app.delete('/api/publish/articles/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    if (!isValidDocId(id)) {
      res.status(400).json({ error: 'Invalid article ID.' });
      return;
    }
    try {
      const db = getAdminDb();
      const docRef = db.collection(COLLECTION_NAME).doc(id);
      const targetSnap = await docRef.get();
      if (!targetSnap.exists) {
        res.status(404).json({ error: 'Article not found.' });
        return;
      }

      const target = targetSnap.data() as StoredArticle;
      await docRef.delete();

      const remainingSnap = await db.collection(COLLECTION_NAME).limit(200).get();
      const remaining = remainingSnap.docs.map((d) => ({
        ...(d.data() as StoredArticle),
        id: d.id,
      }));
      removeOrphanedLocalUploads(collectArticleUploadUrls(target), remaining);

      res.json({ deletedId: id });
    } catch (err) {
      respondWithFirestoreError(res, err, 'Could not delete article from Firestore.');
    }
  });

  // Public: return ONLY public GA4/GTM web tracking IDs (never property ID or service account credentials)
  app.get('/api/analytics/config', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      measurementId: getPublicGa4MeasurementId(),
      streamId: getPublicGa4StreamId(),
      gtmContainerId: getPublicGtmContainerId(),
    });
  });

  // Protected: owner-only GA4 analytics report endpoint reusing PUBLISH_ACCESS_KEY session auth
  app.get('/api/analytics/report', requirePublisherAuth, async (req: Request, res: Response) => {
    const preset = typeof req.query.range === 'string' ? req.query.range : '30d';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : null;
    const compareStart = typeof req.query.compareStart === 'string' ? req.query.compareStart : null;
    const compareEnd = typeof req.query.compareEnd === 'string' ? req.query.compareEnd : null;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const { range, error } = resolveDateRange(preset, {
      startDate,
      endDate,
      compareStart,
      compareEnd,
    });
    if (error || !range) {
      res.status(400).json({ error: error || 'Invalid date range parameters.' });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    try {
      const report = await fetchAnalyticsReport(range, forceRefresh);
      res.json(report);
    } catch (err) {
      if (err instanceof Ga4ServiceError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('GA4 analytics error:', err instanceof Error ? err.message : String(err));
      res.status(503).json({
        error: 'Google Analytics data is temporarily unavailable. Please try again shortly.',
      });
    }
  });

  // Return JSON 404 for unknown /api routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
