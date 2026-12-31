import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  KeyRound,
  LogOut,
  Pencil,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { CategoryCode, type Article, type ArticleImageItem, type ArticleStatus } from '../types/news';
import {
  CATEGORIES,
  CATEGORY_LABEL_MAP,
  estimateReadMinutes,
  formatDisplayDate,
  isSafeHttpUrl,
  slugifyTitle,
} from '../utils/newsLogic';
import { ArticleReaderModal } from './ArticleReaderModal';
import { EditorialImage } from './EditorialImage';

interface PublishNewsPageProps {
  existingPublicArticles: Article[];
  onArticlesChanged: () => Promise<void>;
  onNavigateHome: () => void;
}

interface AuthStatus {
  configured: boolean;
  needsSetup: boolean;
  authenticated: boolean;
  usesEnvKey: boolean;
}

interface ArticleFormState {
  title: string;
  deck: string;
  summary: string;
  bodyText: string;
  imageUrl: string;
  imageCaption: string;
  additionalImages: ArticleImageItem[];
  category: Exclude<CategoryCode, CategoryCode.Headlines>;
  author: string;
  bureau: string;
  sourceUrl: string;
  publishedIsoDate: string;
  seoTitle: string;
  seoDescription: string;
  pullQuote: string;
  placement: 'hero' | 'secondary' | 'spotlight' | 'wire';
}

const SECTION_OPTIONS = CATEGORIES.filter(
  (c): c is { code: Exclude<CategoryCode, CategoryCode.Headlines>; label: string; description: string } =>
    c.code !== CategoryCode.Headlines,
);

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyForm(): ArticleFormState {
  return {
    title: '',
    deck: '',
    summary: '',
    bodyText: '',
    imageUrl: '',
    imageCaption: '',
    additionalImages: [],
    category: CategoryCode.GlobalAffairs,
    author: '',
    bureau: 'International Desk',
    sourceUrl: '',
    publishedIsoDate: getTodayIso(),
    seoTitle: '',
    seoDescription: '',
    pullQuote: '',
    placement: 'wire',
  };
}

function articleToForm(article: Article): ArticleFormState {
  return {
    title: article.title,
    deck: article.deck,
    summary: article.summary,
    bodyText: article.body.join('\n\n'),
    imageUrl: article.imageUrl ?? '',
    imageCaption: article.imageCaption ?? '',
    additionalImages: article.additionalImages ? article.additionalImages.map((img) => ({ ...img })) : [],
    category: article.category,
    author: article.author,
    bureau: article.bureau || 'International Desk',
    sourceUrl: article.sourceUrl ?? '',
    publishedIsoDate: article.publishedIsoDate || getTodayIso(),
    seoTitle: article.seoTitle ?? '',
    seoDescription: article.seoDescription ?? '',
    pullQuote: article.pullQuote ?? '',
    placement: article.placement ?? 'wire',
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export function PublishNewsPage({
  existingPublicArticles,
  onArticlesChanged,
  onNavigateHome,
}: PublishNewsPageProps) {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  // Session token lives strictly in React memory (never localStorage / sessionStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [confirmKeyInput, setConfirmKeyInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [managedArticles, setManagedArticles] = useState<Article[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<ArticleStatus | null>(null);
  const [form, setForm] = useState<ArticleFormState>(() => createEmptyForm());
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [previewArticle, setPreviewArticle] = useState<Article | null>(null);

  const authHeaders = useCallback(
    (tokenOverride?: string | null): HeadersInit => {
      const token = tokenOverride ?? sessionToken;
      return token
        ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json' };
    },
    [sessionToken],
  );

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/publish/status');
      const data = await res.json();
      setAuthStatus(data);
    } catch {
      setAuthError('Unable to reach the publishing server.');
    }
  }, []);

  const loadManagedArticles = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? sessionToken;
      if (!token) return;
      setLoadingArticles(true);
      try {
        const res = await fetch('/api/publish/articles', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
          setSessionToken(null);
          setAuthError('Your session expired. Please enter your owner access key again.');
          return;
        }
        if (!res.ok) {
          throw new Error('Could not load articles.');
        }
        const data = await res.json();
        setManagedArticles(Array.isArray(data.articles) ? data.articles : []);
      } catch {
        setFeedback({ type: 'error', message: 'Could not load saved drafts and published articles.' });
      } finally {
        setLoadingArticles(false);
      }
    },
    [sessionToken],
  );

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Publishing Studio — The Meridian';
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdRobots = !robotsMeta;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    const prevRobots = robotsMeta.content;
    robotsMeta.content = 'noindex, nofollow';

    void loadStatus();

    return () => {
      document.title = prevTitle;
      if (robotsMeta) {
        if (createdRobots) {
          robotsMeta.remove();
        } else {
          robotsMeta.content = prevRobots;
        }
      }
    };
  }, [loadStatus]);

  useEffect(() => {
    if (sessionToken) {
      void loadManagedArticles(sessionToken);
    }
  }, [sessionToken, loadManagedArticles]);

  const handleSetupKey = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    if (accessKeyInput.trim().length < 10) {
      setAuthError('Choose an owner access key of at least 10 characters.');
      return;
    }
    if (accessKeyInput !== confirmKeyInput) {
      setAuthError('The access keys do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/publish/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey: accessKeyInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not configure owner access key.');
        return;
      }
      setSessionToken(data.token);
      setAccessKeyInput('');
      setConfirmKeyInput('');
      setAuthStatus({ configured: true, needsSetup: false, authenticated: true, usesEnvKey: false });
    } catch {
      setAuthError('Could not contact server to configure the access key.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUnlock = async (event: FormEvent) => {
    event.preventDefault();
    setAuthError(null);
    if (!accessKeyInput.trim()) {
      setAuthError('Please enter your owner access key.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/publish/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessKey: accessKeyInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Invalid owner access key.');
        return;
      }
      setSessionToken(data.token);
      setAccessKeyInput('');
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: true } : { configured: true, needsSetup: false, authenticated: true, usesEnvKey: false },
      );
    } catch {
      setAuthError('Unable to verify the access key right now.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (sessionToken) {
      try {
        await fetch('/api/publish/logout', {
          method: 'POST',
          headers: authHeaders(),
        });
      } catch {
        // Ignore network failure while clearing in-memory session
      }
    }
    setSessionToken(null);
    setManagedArticles([]);
    setEditingId(null);
    setEditingStatus(null);
    setForm(createEmptyForm());
    setFeedback(null);
  };

  const uploadSingleFile = async (file: File): Promise<string> => {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Each image must be smaller than 5 MB.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    const res = await fetch('/api/publish/uploads', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ dataUrl }),
    });
    const data = await res.json();
    if (!res.ok || !data.url) {
      throw new Error(data.error || 'Image upload failed.');
    }
    return data.url;
  };

  const handleFeaturedImageUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    setFeedback(null);
    try {
      const url = await uploadSingleFile(file);
      setForm((prev) => ({ ...prev, imageUrl: url }));
      setFeedback({ type: 'success', message: 'Featured image uploaded.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to upload featured image.',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAdditionalImagesUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length === 0) return;
    setUploadingImage(true);
    setFeedback(null);
    try {
      const uploaded: ArticleImageItem[] = [];
      for (const file of files.slice(0, 6)) {
        const url = await uploadSingleFile(file);
        uploaded.push({ url, caption: '', alt: file.name.replace(/\.[^.]+$/, '') });
      }
      setForm((prev) => ({
        ...prev,
        additionalImages: [...prev.additionalImages, ...uploaded].slice(0, 8),
      }));
      setFeedback({
        type: 'success',
        message: `Uploaded ${uploaded.length} additional ${uploaded.length === 1 ? 'image' : 'images'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to upload additional images.',
      });
    } finally {
      setUploadingImage(false);
    }
  };

  const buildPreviewObject = (data: ArticleFormState): Article => {
    const paragraphs = data.bodyText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    return {
      id: editingId ?? 'preview-draft',
      slug: slugifyTitle(data.title || 'preview-article'),
      category: data.category,
      title: data.title.trim() || 'Untitled Report',
      deck: data.deck.trim() || data.summary.trim() || 'Add a subtitle to preview it here.',
      summary: data.summary.trim() || data.deck.trim() || 'Add a short description.',
      author: data.author.trim() || 'The Meridian Desk',
      bureau: data.bureau.trim() || 'International Desk',
      publishedIsoDate: data.publishedIsoDate || getTodayIso(),
      publishedAt: formatDisplayDate(data.publishedIsoDate || getTodayIso()),
      timeAgo: 'Preview',
      readMinutes: estimateReadMinutes(paragraphs.length > 0 ? paragraphs : [data.deck]),
      imageUrl: data.imageUrl.trim() || undefined,
      imageAlt: data.imageCaption.trim() || data.title.trim() || 'Featured photograph',
      imageCaption: data.imageCaption.trim(),
      additionalImages: data.additionalImages,
      pullQuote: data.pullQuote.trim(),
      body: paragraphs.length > 0 ? paragraphs : ['Start writing your article content above to preview it inside The Meridian layout.'],
      sourceUrl: data.sourceUrl.trim() && isSafeHttpUrl(data.sourceUrl) ? data.sourceUrl.trim() : undefined,
      seoTitle: data.seoTitle.trim() || undefined,
      seoDescription: data.seoDescription.trim() || undefined,
      placement: data.placement,
      status: editingStatus ?? 'draft',
      isCustom: true,
    };
  };

  const handleSave = async (targetStatus: ArticleStatus) => {
    setFeedback(null);
    if (!form.title.trim()) {
      setFeedback({ type: 'error', message: 'Please enter a headline before saving.' });
      return;
    }
    if (targetStatus === 'published') {
      if (!form.deck.trim()) {
        setFeedback({ type: 'error', message: 'Please enter a subtitle before publishing.' });
        return;
      }
      if (!form.summary.trim()) {
        setFeedback({ type: 'error', message: 'Please enter a short description before publishing.' });
        return;
      }
      if (!form.bodyText.trim()) {
        setFeedback({ type: 'error', message: 'Please enter full article content before publishing.' });
        return;
      }
      if (!form.author.trim()) {
        setFeedback({ type: 'error', message: 'Please enter a reporter or author name before publishing.' });
        return;
      }
    }
    if (!isSafeHttpUrl(form.sourceUrl)) {
      setFeedback({ type: 'error', message: 'Original source URL must start with https:// or http://.' });
      return;
    }

    const paragraphs = form.bodyText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const payload = {
      title: form.title.trim(),
      deck: form.deck.trim(),
      summary: form.summary.trim(),
      body: paragraphs,
      imageUrl: form.imageUrl.trim(),
      imageCaption: form.imageCaption.trim(),
      imageAlt: form.imageCaption.trim() || form.title.trim(),
      additionalImages: form.additionalImages,
      category: form.category,
      author: form.author.trim(),
      bureau: form.bureau.trim() || 'International Desk',
      sourceUrl: form.sourceUrl.trim(),
      publishedIsoDate: form.publishedIsoDate || getTodayIso(),
      seoTitle: form.seoTitle.trim(),
      seoDescription: form.seoDescription.trim(),
      pullQuote: form.pullQuote.trim(),
      placement: form.placement,
      status: targetStatus,
    };

    setSaving(true);
    try {
      const endpoint = editingId
        ? `/api/publish/articles/${encodeURIComponent(editingId)}`
        : '/api/publish/articles';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 401) {
        setSessionToken(null);
        setAuthError('Your session expired. Please unlock again.');
        return;
      }
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'Could not save article.' });
        return;
      }

      const saved: Article = data.article;
      setEditingId(saved.id);
      setEditingStatus(saved.status ?? targetStatus);
      await loadManagedArticles();
      await onArticlesChanged();

      setFeedback({
        type: 'success',
        message:
          targetStatus === 'published'
            ? `Published “${saved.title}” — it is now live on The Meridian.`
            : `Saved draft “${saved.title}”.`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'Network error while saving the article.' });
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (article: Article) => {
    setEditingId(article.id);
    setEditingStatus(article.status ?? 'draft');
    setForm(articleToForm(article));
    setFeedback(null);
    setConfirmDeleteId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNewArticle = () => {
    setEditingId(null);
    setEditingStatus(null);
    setForm(createEmptyForm());
    setFeedback(null);
    setConfirmDeleteId(null);
  };

  const handleDelete = async (id: string) => {
    setFeedback(null);
    try {
      const res = await fetch(`/api/publish/articles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        setSessionToken(null);
        setAuthError('Your session expired. Please unlock again.');
        return;
      }
      if (!res.ok) {
        const data = await res.json();
        setFeedback({ type: 'error', message: data.error || 'Could not delete article.' });
        return;
      }
      if (editingId === id) {
        handleNewArticle();
      }
      setConfirmDeleteId(null);
      await loadManagedArticles();
      await onArticlesChanged();
      setFeedback({ type: 'success', message: 'Article deleted.' });
    } catch {
      setFeedback({ type: 'error', message: 'Network error while deleting the article.' });
    }
  };

  const liveWordCount = useMemo(
    () => form.bodyText.trim().split(/\s+/).filter(Boolean).length,
    [form.bodyText],
  );

  // Unauthenticated gate view
  if (!sessionToken) {
    const needsSetup = authStatus?.needsSetup === true;

    return (
      <div className="min-h-screen bg-[#FFEEDD] text-[#231115]">
        <header className="border-b border-[#66001F]/20 bg-[#FFEEDD]">
          <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-4 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#231115] transition-colors hover:text-[#66001F]"
            >
              <ArrowLeft className="h-4 w-4 text-[#66001F]" aria-hidden="true" />
              <span>Return to The Meridian</span>
            </button>
            <span className="font-editorial text-xl font-bold text-[#231115]">The Meridian</span>
          </div>
        </header>

        <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-16 sm:py-24">
          <div className="rounded-sm border border-[#66001F]/25 bg-[#FFD8BE]/65 p-7">
            <div className="flex items-center gap-2 text-[#66001F]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
              <span className="text-xs font-bold tracking-wide">Private Editorial Access</span>
            </div>

            <h1 className="mt-3 font-editorial text-3xl font-bold leading-tight text-[#231115]">
              {needsSetup ? 'Set Owner Access Key' : 'Enter Owner Access Key'}
            </h1>

            <p className="mt-2.5 text-sm leading-relaxed text-[#4F3238]">
              {needsSetup
                ? 'Create a private access key (at least 10 characters) to lock this publishing studio. You can also set PUBLISH_ACCESS_KEY in your server environment secrets.'
                : 'This private publishing desk is restricted to the owner of The Meridian. Enter your access key to continue.'}
            </p>

            {authError && (
              <p
                role="alert"
                className="mt-4 rounded-sm border border-[#66001F]/40 bg-[#FFEEDD] px-3 py-2 text-xs font-semibold text-[#66001F]"
              >
                {authError}
              </p>
            )}

            <form
              onSubmit={needsSetup ? handleSetupKey : handleUnlock}
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="owner-access-key"
                  className="block text-xs font-semibold text-[#231115]"
                >
                  {needsSetup ? 'New Owner Access Key' : 'Owner Access Key'}
                </label>
                <input
                  id="owner-access-key"
                  type="password"
                  value={accessKeyInput}
                  onChange={(e) => setAccessKeyInput(e.target.value)}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  placeholder={needsSetup ? 'Minimum 10 characters' : 'Enter your private key'}
                  className="mt-1.5 h-11 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] placeholder:text-[#5C3A41]/70 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {needsSetup && (
                <div>
                  <label
                    htmlFor="confirm-access-key"
                    className="block text-xs font-semibold text-[#231115]"
                  >
                    Confirm Access Key
                  </label>
                  <input
                    id="confirm-access-key"
                    type="password"
                    value={confirmKeyInput}
                    onChange={(e) => setConfirmKeyInput(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Re-enter your private key"
                    className="mt-1.5 h-11 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] placeholder:text-[#5C3A41]/70 focus:border-[#66001F] focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy || !authStatus}
                className="inline-flex h-11 w-full items-center justify-center rounded-sm bg-[#66001F] px-5 text-sm font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
              >
                {authBusy
                  ? 'Verifying…'
                  : needsSetup
                    ? 'Set Key & Open Studio'
                    : 'Unlock Publishing Studio'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // Authenticated Publishing Studio
  return (
    <div className="min-h-screen bg-[#FFEEDD] text-[#231115]">
      <header className="border-b-2 border-[#66001F] bg-[#FFEEDD]">
        <div className="mx-auto flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:max-w-[1320px] lg:px-8">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#66001F]/25 px-3 text-xs font-semibold text-[#231115] transition-colors hover:bg-[#FFD8BE]"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />
              <span>View Site</span>
            </button>
            <div>
              <h1 className="font-editorial text-2xl font-bold leading-none text-[#231115]">
                The Meridian — Publishing Studio
              </h1>
              <p className="mt-1 text-xs text-[#5C3A41]">
                Private owner desk · Changes publish directly to the live website
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {editingId && (
              <button
                type="button"
                onClick={handleNewArticle}
                className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-[#66001F]/30 px-3 text-xs font-semibold text-[#231115] transition-colors hover:bg-[#FFD8BE]"
              >
                <Plus className="h-3.5 w-3.5 text-[#66001F]" aria-hidden="true" />
                <span>New Article</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-sm bg-[#66001F] px-3.5 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lock Studio</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] px-4 py-7 sm:px-6 lg:px-8">
        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            className={`mb-6 rounded-sm border px-4 py-3 text-sm font-medium ${
              feedback.type === 'error'
                ? 'border-[#66001F] bg-[#FFD8BE] text-[#66001F]'
                : 'border-[#66001F]/30 bg-[#FFD8BE]/60 text-[#231115]'
            }`}
          >
            {feedback.message}
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          {/* Left: Article Creation & Editing Form */}
          <section className="lg:col-span-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#66001F]/25 pb-3">
              <div>
                <h2 className="font-editorial text-xl font-bold text-[#231115]">
                  {editingId ? 'Edit Article' : 'Compose Daily Report'}
                </h2>
                <p className="text-xs text-[#5C3A41]">
                  {editingId
                    ? `Current status: ${editingStatus === 'published' ? 'Published' : 'Draft'}`
                    : 'Save as a draft at any time, preview in the full reader, or publish immediately.'}
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#5C3A41]">
                {liveWordCount} words · {estimateReadMinutes([form.bodyText])} min read
              </span>
            </div>

            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void handleSave('published');
              }}
              className="space-y-6"
            >
              {/* 1. Headline */}
              <div>
                <label htmlFor="pub-title" className="block text-xs font-bold text-[#231115]">
                  1. Headline *
                </label>
                <input
                  id="pub-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Enter a clear, authoritative headline"
                  className="mt-1.5 h-11 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 font-editorial text-lg text-[#231115] placeholder:font-sans placeholder:text-sm placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {/* 2. Subtitle */}
              <div>
                <label htmlFor="pub-deck" className="block text-xs font-bold text-[#231115]">
                  2. Subtitle *
                </label>
                <textarea
                  id="pub-deck"
                  rows={2}
                  value={form.deck}
                  onChange={(e) => setForm((prev) => ({ ...prev, deck: e.target.value }))}
                  placeholder="A concise deck expanding on the headline beneath the title"
                  className="mt-1.5 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] p-3 text-sm leading-relaxed text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {/* 3. Short Description */}
              <div>
                <label htmlFor="pub-summary" className="block text-xs font-bold text-[#231115]">
                  3. Short Description *
                </label>
                <textarea
                  id="pub-summary"
                  rows={2}
                  value={form.summary}
                  onChange={(e) => setForm((prev) => ({ ...prev, summary: e.target.value }))}
                  placeholder="Brief 1–2 line summary displayed on homepage news cards and search results"
                  className="mt-1.5 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] p-3 text-sm leading-relaxed text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {/* 4. Full Article Content */}
              <div>
                <label htmlFor="pub-body" className="block text-xs font-bold text-[#231115]">
                  4. Full Article Content *
                </label>
                <p className="mt-0.5 text-xs text-[#5C3A41]">
                  Separate paragraphs with a blank line (press Enter twice).
                </p>
                <textarea
                  id="pub-body"
                  rows={10}
                  value={form.bodyText}
                  onChange={(e) => setForm((prev) => ({ ...prev, bodyText: e.target.value }))}
                  placeholder="Write or paste the edited full article prose here…"
                  className="mt-1.5 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] p-3 text-[15px] leading-relaxed text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {/* Pull Quote (optional editorial flourish) */}
              <div>
                <label htmlFor="pub-quote" className="block text-xs font-bold text-[#231115]">
                  Pull Quote (Optional)
                </label>
                <input
                  id="pub-quote"
                  type="text"
                  value={form.pullQuote}
                  onChange={(e) => setForm((prev) => ({ ...prev, pullQuote: e.target.value }))}
                  placeholder="Highlighted editorial quote shown inside the article reader"
                  className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                />
              </div>

              {/* 5 & 7. Featured Image Upload + Caption */}
              <div className="rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#231115]">5. Featured Image</p>
                    <p className="text-xs text-[#5C3A41]">JPEG, PNG, WebP, or GIF up to 5 MB.</p>
                  </div>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-[#66001F]/35 bg-[#FFEEDD] px-3 text-xs font-semibold text-[#66001F] transition-colors hover:bg-[#FFD8BE]">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingImage ? 'Uploading…' : 'Upload Featured Image'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={handleFeaturedImageUpload}
                      disabled={uploadingImage}
                      className="sr-only"
                    />
                  </label>
                </div>

                {form.imageUrl && (
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start">
                    <div className="w-full max-w-[220px] overflow-hidden rounded-sm border border-[#66001F]/20">
                      <EditorialImage
                        src={form.imageUrl}
                        alt={form.imageCaption || form.title || 'Featured preview'}
                        className="aspect-[16/10] w-full"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, imageUrl: '' }))}
                      className="self-start text-xs font-semibold text-[#66001F] underline underline-offset-4 hover:text-[#490016]"
                    >
                      Remove image
                    </button>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="pub-image-url" className="block text-xs font-semibold text-[#231115]">
                      Or Image URL
                    </label>
                    <input
                      id="pub-image-url"
                      type="text"
                      inputMode="url"
                      value={form.imageUrl}
                      onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                      placeholder="https://… or upload above"
                      className="mt-1 h-9 w-full rounded-sm border border-[#66001F]/25 bg-[#FFEEDD] px-2.5 text-xs text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="pub-image-caption" className="block text-xs font-semibold text-[#231115]">
                      Featured Image Caption
                    </label>
                    <input
                      id="pub-image-caption"
                      type="text"
                      value={form.imageCaption}
                      onChange={(e) => setForm((prev) => ({ ...prev, imageCaption: e.target.value }))}
                      placeholder="Fig. 1 — Caption shown below the photograph"
                      className="mt-1 h-9 w-full rounded-sm border border-[#66001F]/25 bg-[#FFEEDD] px-2.5 text-xs text-[#231115] placeholder:text-[#5C3A41]/65 focus:border-[#66001F] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* 6 & 7. Additional Article Images + Captions */}
              <div className="rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#231115]">
                      6. Additional Article Images ({form.additionalImages.length})
                    </p>
                    <p className="text-xs text-[#5C3A41]">
                      Upload extra photographs with individual captions shown inside the article.
                    </p>
                  </div>
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-sm border border-[#66001F]/35 bg-[#FFEEDD] px-3 text-xs font-semibold text-[#66001F] transition-colors hover:bg-[#FFD8BE]">
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Images</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      multiple
                      onChange={handleAdditionalImagesUpload}
                      disabled={uploadingImage}
                      className="sr-only"
                    />
                  </label>
                </div>

                {form.additionalImages.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {form.additionalImages.map((img, index) => (
                      <div
                        key={`${img.url}-${index}`}
                        className="flex flex-col gap-3 rounded-sm border border-[#66001F]/15 bg-[#FFEEDD] p-3 sm:flex-row sm:items-center"
                      >
                        <EditorialImage
                          src={img.url}
                          alt={img.alt || img.caption || `Additional image ${index + 1}`}
                          className="aspect-[16/10] w-full shrink-0 rounded-sm sm:w-28"
                        />
                        <div className="flex-1">
                          <label
                            htmlFor={`extra-caption-${index}`}
                            className="block text-[11px] font-semibold text-[#5C3A41]"
                          >
                            Image {index + 2} Caption
                          </label>
                          <input
                            id={`extra-caption-${index}`}
                            type="text"
                            value={img.caption}
                            onChange={(e) => {
                              const value = e.target.value;
                              setForm((prev) => ({
                                ...prev,
                                additionalImages: prev.additionalImages.map((item, idx) =>
                                  idx === index ? { ...item, caption: value } : item,
                                ),
                              }));
                            }}
                            placeholder="Write caption for this photograph"
                            className="mt-1 h-9 w-full rounded-sm border border-[#66001F]/25 bg-white/60 px-2.5 text-xs text-[#231115] focus:border-[#66001F] focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              additionalImages: prev.additionalImages.filter((_, idx) => idx !== index),
                            }))
                          }
                          aria-label={`Remove additional image ${index + 2}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-[#5C3A41] hover:bg-[#FFD8BE] hover:text-[#66001F]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 8, 9, 10, 11. Category, Placement, Author, Bureau, Source URL, Date */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="pub-category" className="block text-xs font-bold text-[#231115]">
                    7. Category *
                  </label>
                  <select
                    id="pub-category"
                    value={form.category}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category: e.target.value as Exclude<CategoryCode, CategoryCode.Headlines>,
                      }))
                    }
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  >
                    {SECTION_OPTIONS.map((cat) => (
                      <option key={cat.code} value={cat.code}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-[#5C3A41]">
                    Published reports also appear automatically under Headlines.
                  </p>
                </div>

                <div>
                  <label htmlFor="pub-placement" className="block text-xs font-bold text-[#231115]">
                    Homepage Placement
                  </label>
                  <select
                    id="pub-placement"
                    value={form.placement}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        placement: e.target.value as ArticleFormState['placement'],
                      }))
                    }
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  >
                    <option value="wire">Latest Wire & More Dispatches</option>
                    <option value="secondary">Homepage 3-Card Section</option>
                    <option value="spotlight">Editor’s Briefing Spotlight</option>
                    <option value="hero">Lead Featured Hero</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="pub-author" className="block text-xs font-bold text-[#231115]">
                    8. Reporter / Author Name *
                  </label>
                  <input
                    id="pub-author"
                    type="text"
                    value={form.author}
                    onChange={(e) => setForm((prev) => ({ ...prev, author: e.target.value }))}
                    placeholder="e.g. Meera Krishnan"
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="pub-bureau" className="block text-xs font-bold text-[#231115]">
                    Bureau / Location
                  </label>
                  <input
                    id="pub-bureau"
                    type="text"
                    value={form.bureau}
                    onChange={(e) => setForm((prev) => ({ ...prev, bureau: e.target.value }))}
                    placeholder="e.g. London, Geneva, Singapore"
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="pub-source" className="block text-xs font-bold text-[#231115]">
                    9. Original Source URL
                  </label>
                  <input
                    id="pub-source"
                    type="url"
                    value={form.sourceUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, sourceUrl: e.target.value }))}
                    placeholder="https://example.com/original-report"
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="pub-date" className="block text-xs font-bold text-[#231115]">
                    10. Publication Date
                  </label>
                  <input
                    id="pub-date"
                    type="date"
                    value={form.publishedIsoDate}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, publishedIsoDate: e.target.value }))
                    }
                    className="mt-1.5 h-10 w-full rounded-sm border border-[#66001F]/30 bg-[#FFEEDD] px-3 font-mono text-sm text-[#231115] focus:border-[#66001F] focus:outline-none"
                  />
                </div>
              </div>

              {/* 12. SEO Title & Description */}
              <div className="rounded-sm border border-[#66001F]/20 bg-[#FFD8BE]/40 p-4">
                <p className="text-xs font-bold text-[#231115]">11. SEO Metadata (Optional)</p>
                <div className="mt-3 grid grid-cols-1 gap-4">
                  <div>
                    <label htmlFor="pub-seo-title" className="block text-xs font-semibold text-[#231115]">
                      SEO Title
                    </label>
                    <input
                      id="pub-seo-title"
                      type="text"
                      value={form.seoTitle}
                      onChange={(e) => setForm((prev) => ({ ...prev, seoTitle: e.target.value }))}
                      placeholder="Defaults to article headline if left blank"
                      className="mt-1 h-9 w-full rounded-sm border border-[#66001F]/25 bg-[#FFEEDD] px-3 text-xs text-[#231115] focus:border-[#66001F] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="pub-seo-desc" className="block text-xs font-semibold text-[#231115]">
                      SEO Description
                    </label>
                    <textarea
                      id="pub-seo-desc"
                      rows={2}
                      value={form.seoDescription}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, seoDescription: e.target.value }))
                      }
                      placeholder="Defaults to short description if left blank"
                      className="mt-1 w-full rounded-sm border border-[#66001F]/25 bg-[#FFEEDD] p-2.5 text-xs text-[#231115] focus:border-[#66001F] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Publishing Controls */}
              <div className="flex flex-wrap items-center gap-3 border-t border-[#66001F]/25 pt-5">
                <button
                  type="button"
                  disabled={saving || uploadingImage}
                  onClick={() => void handleSave('draft')}
                  className="inline-flex h-11 items-center gap-2 rounded-sm border border-[#66001F]/35 bg-[#FFEEDD] px-5 text-xs font-semibold text-[#231115] transition-colors hover:bg-[#FFD8BE] disabled:opacity-60"
                >
                  Save Draft
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewArticle(buildPreviewObject(form))}
                  className="inline-flex h-11 items-center gap-2 rounded-sm border border-[#66001F]/35 bg-[#FFD8BE] px-5 text-xs font-semibold text-[#66001F] transition-colors hover:bg-[#f7cba9]"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Preview Article</span>
                </button>

                <button
                  type="submit"
                  disabled={saving || uploadingImage}
                  className="inline-flex h-11 items-center gap-2 rounded-sm bg-[#66001F] px-6 text-xs font-semibold text-[#FFEEDD] transition-colors hover:bg-[#490016] disabled:opacity-60"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {saving
                      ? 'Saving…'
                      : editingId && editingStatus === 'published'
                        ? 'Update Published Article'
                        : 'Publish Now'}
                  </span>
                </button>
              </div>
            </form>
          </section>

          {/* Right: Managed Drafts & Published Articles Rail (#FFD8BE) */}
          <aside className="rounded-sm border border-[#66001F]/20 bg-[#FFD8BE] p-5 lg:col-span-4 lg:sticky lg:top-6">
            <div className="flex items-center justify-between border-b border-[#66001F]/25 pb-3">
              <h2 className="font-editorial text-lg font-bold text-[#231115]">
                Your Articles ({managedArticles.length})
              </h2>
              <button
                type="button"
                onClick={handleNewArticle}
                className="text-xs font-semibold text-[#66001F] underline underline-offset-4 hover:text-[#490016]"
              >
                New
              </button>
            </div>

            {loadingArticles ? (
              <p className="py-8 text-center text-xs text-[#5C3A41]">Loading articles…</p>
            ) : managedArticles.length === 0 ? (
              <div className="py-10 text-center">
                <p className="font-editorial text-base font-semibold text-[#231115]">
                  No custom articles yet
                </p>
                <p className="mt-1.5 text-xs text-[#5C3A41]">
                  Drafts and live stories you add here will appear in this list. Existing sample
                  reports remain intact on the site.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#66001F]/18">
                {managedArticles.map((article) => {
                  const isPublished = article.status === 'published';
                  const isConfirmingDelete = confirmDeleteId === article.id;
                  return (
                    <li key={article.id} className="py-4 first:pt-3 last:pb-0">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#5C3A41]">
                        <span className="font-bold text-[#66001F]">
                          {isPublished ? 'Published' : 'Draft'}
                        </span>
                        <span aria-hidden="true" className="opacity-50">
                          ·
                        </span>
                        <span>{CATEGORY_LABEL_MAP[article.category]}</span>
                        <span aria-hidden="true" className="opacity-50">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">{article.publishedAt}</span>
                      </div>

                      <h3 className="mt-1 font-editorial text-[15px] font-bold leading-snug text-[#231115]">
                        {article.title}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => handleEdit(article)}
                          className="inline-flex items-center gap-1 text-[#231115] hover:text-[#66001F]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPreviewArticle(article)}
                          className="inline-flex items-center gap-1 text-[#231115] hover:text-[#66001F]"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Preview</span>
                        </button>

                        {!isConfirmingDelete ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(article.id)}
                            className="inline-flex items-center gap-1 text-[#66001F] hover:text-[#490016]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-[#66001F]">
                            <button
                              type="button"
                              onClick={() => void handleDelete(article.id)}
                              className="rounded-sm bg-[#66001F] px-2 py-0.5 text-[11px] font-semibold text-[#FFEEDD] hover:bg-[#490016]"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[11px] text-[#5C3A41] underline"
                            >
                              Cancel
                            </button>
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      </main>

      <ArticleReaderModal
        article={previewArticle}
        relatedArticles={existingPublicArticles
          .filter((a) => a.id !== previewArticle?.id)
          .slice(0, 4)}
        onClose={() => setPreviewArticle(null)}
        onSelectRelated={() => {}}
        previewMode
      />
    </div>
  );
}
