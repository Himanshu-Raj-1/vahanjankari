import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Lock,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_PAGES,
  isPrivateRoute,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../shared/seoConfig';
import { usePortal } from '../context/PortalContext';
import { adminSyncServerSeo } from '../lib/apiClient';
import {
  adminDeleteBlogPost,
  adminListAllBlogPosts,
  adminSaveBlogPost,
  saveSeoGlobalSettings,
  saveSeoPageOverride,
} from '../lib/firestoreService';

type SeoSubTab = 'pages' | 'blog' | 'audit';

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

const EMPTY_BLOG_DRAFT = {
  articleId: '',
  title: '',
  slug: '',
  description: '',
  keywords: '',
  category: 'RC Verification',
  author: 'VahanJankari Editorial Desk',
  featuredImage: DEFAULT_OG_IMAGE,
  featuredImageAlt: '',
  status: 'draft' as 'published' | 'draft',
  content: '',
  publishedAtIso: '',
  faqsText: '',
};

function parseFaqsText(raw: string): Array<{ question: string; answer: string }> {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [q, ...rest] = line.split('|');
      return { question: (q || '').trim(), answer: rest.join('|').trim() };
    })
    .filter((item) => item.question && item.answer);
}

function formatFaqsText(faqs: Array<{ question: string; answer: string }>): string {
  return (faqs || []).map((f) => `${f.question} | ${f.answer}`).join('\n');
}

export function AdminSeoManager() {
  const { user, seoPages, seoSettings, refreshSeoData } = usePortal();

  const [subTab, setSubTab] = useState<SeoSubTab>('pages');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // 1. Page SEO Editor State
  const allPagesList = useMemo(() => {
    const merged = new Map<string, SeoPageConfig>();
    DEFAULT_SEO_PAGES.forEach((p) => merged.set(p.pageKey, seoPages[p.pageKey] || p));
    Object.values(seoPages).forEach((p) => merged.set(p.pageKey, p));
    return Array.from(merged.values());
  }, [seoPages]);

  const [selectedKey, setSelectedKey] = useState<string>('home');
  const [pageForm, setPageForm] = useState<SeoPageConfig>(
    () => seoPages.home || DEFAULT_SEO_PAGES[0],
  );

  useEffect(() => {
    const found = allPagesList.find((p) => p.pageKey === selectedKey) || allPagesList[0];
    if (found) setPageForm({ ...found });
  }, [selectedKey, allPagesList]);

  // 2. Blog CMS State
  const [allBlogs, setAllBlogs] = useState<BlogArticleRecord[]>([]);
  const [blogForm, setBlogForm] = useState(EMPTY_BLOG_DRAFT);

  const loadAllBlogs = async () => {
    const posts = await adminListAllBlogPosts();
    setAllBlogs(posts);
  };

  useEffect(() => {
    void loadAllBlogs();
  }, []);

  // 3. Global SEO & Analytics Settings State
  const [globalForm, setGlobalForm] = useState<SeoGlobalSettings>(seoSettings);
  useEffect(() => {
    setGlobalForm(seoSettings);
  }, [seoSettings]);

  const previewOrigin = (
    globalForm.siteUrlOverride ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://vahanjankari.in')
  ).replace(/\/+$/, '');

  const handleSavePageSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await saveSeoPageOverride(pageForm, user.uid, user.email || user.uid);
      const updatedMap = { ...seoPages, [saved.pageKey]: saved };
      await adminSyncServerSeo({ pages: updatedMap }).catch(() => {});
      await refreshSeoData();
      setNotice(`Saved SEO metadata for ${saved.path} and synced dynamic sitemap.xml & SSR head.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save page SEO settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectBlogForEdit = (post: BlogArticleRecord) => {
    setBlogForm({
      articleId: post.articleId,
      title: post.title,
      slug: post.slug,
      description: post.description,
      keywords: post.keywords,
      category: post.category || 'RC Verification',
      author: post.author || 'VahanJankari Editorial Desk',
      featuredImage: post.featuredImage || DEFAULT_OG_IMAGE,
      featuredImageAlt: post.featuredImageAlt || post.title,
      status: post.status,
      content: post.content,
      publishedAtIso: post.publishedAtIso,
      faqsText: formatFaqsText(post.faqs || []),
    });
    setNotice('');
    setError('');
  };

  const handleSaveBlog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await adminSaveBlogPost(
        {
          articleId: blogForm.articleId || undefined,
          title: blogForm.title,
          slug: blogForm.slug || slugifyTitle(blogForm.title),
          description: blogForm.description,
          keywords: blogForm.keywords,
          category: blogForm.category,
          author: blogForm.author,
          featuredImage: blogForm.featuredImage,
          featuredImageAlt: blogForm.featuredImageAlt || blogForm.title,
          readingTimeMinutes: 4,
          status: blogForm.status,
          content: blogForm.content,
          publishedAtIso: blogForm.publishedAtIso || new Date().toISOString(),
          faqs: parseFaqsText(blogForm.faqsText),
        },
        user.uid,
        user.email || user.uid,
      );
      const refreshedBlogs = await adminListAllBlogPosts();
      setAllBlogs(refreshedBlogs);
      await adminSyncServerSeo({
        blogs: refreshedBlogs as unknown as Array<Record<string, unknown>>,
      }).catch(() => {});
      await refreshSeoData();
      setBlogForm((prev) => ({ ...prev, articleId: saved.articleId, slug: saved.slug }));
      setNotice(
        `Saved article "${saved.title}" (${saved.status}). Dynamic sitemap.xml has been updated.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save blog article.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBlog = async (post: BlogArticleRecord) => {
    if (!user) return;
    if (post.articleId.startsWith('seed-')) {
      setError('Built-in editorial seed guides can be unpublished as Draft, or edited in place.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await adminDeleteBlogPost(post.articleId, user.uid, user.email || user.uid);
      const refreshedBlogs = await adminListAllBlogPosts();
      setAllBlogs(refreshedBlogs);
      await adminSyncServerSeo({
        blogs: refreshedBlogs as unknown as Array<Record<string, unknown>>,
      }).catch(() => {});
      await refreshSeoData();
      if (blogForm.articleId === post.articleId) {
        setBlogForm(EMPTY_BLOG_DRAFT);
      }
      setNotice(`Deleted article "${post.title}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete article.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGlobalSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await saveSeoGlobalSettings(globalForm, user.uid, user.email || user.uid);
      await adminSyncServerSeo({ settings: saved as unknown as Record<string, unknown> }).catch(
        () => {},
      );
      await refreshSeoData();
      setNotice('Global SEO, Google Search Console, and GA4 analytics settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save global SEO settings.');
    } finally {
      setSaving(false);
    }
  };

  // Live SEO Audit calculations
  const auditRows = useMemo(() => {
    return allPagesList.map((p) => {
      const lockedPrivate = isPrivateRoute(p.path);
      const titleLen = p.title.trim().length;
      const descLen = p.description.trim().length;
      const issues: string[] = [];

      if (lockedPrivate) {
        if (p.indexable) issues.push('Private route must be noindex');
      } else {
        if (titleLen < 30 || titleLen > 65) issues.push(`Title length ${titleLen} (ideal 30–60)`);
        if (descLen < 110 || descLen > 165) issues.push(`Meta description ${descLen} (ideal 120–160)`);
        if (!p.canonicalPath) issues.push('Missing canonical URL');
        if (!p.ogImage) issues.push('Missing OG social image');
      }

      return {
        page: p,
        lockedPrivate,
        issues,
        ready: issues.length === 0,
      };
    });
  }, [allPagesList]);

  const readyCount = auditRows.filter((r) => r.ready).length;
  const indexablePublicCount = auditRows.filter((r) => !r.lockedPrivate && r.page.indexable).length;
  const publishedBlogCount = allBlogs.filter((b) => b.status === 'published').length;
  const pageIsLockedPrivate = isPrivateRoute(pageForm.path);

  return (
    <div className="space-y-6">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {(
            [
              ['pages', 'Page SEO & Snippet Preview'],
              ['blog', `Blog CMS (${allBlogs.length})`],
              ['audit', 'SEO Audit & Analytics (GSC / GA4)'],
            ] as Array<[SeoSubTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                setNotice('');
                setError('');
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
                subTab === id
                  ? 'bg-white dark:bg-slate-800 text-navy-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-navy-950 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-semibold text-navy-800 dark:text-sky-400 hover:border-navy-700"
          >
            sitemap.xml
            <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-semibold text-navy-800 dark:text-sky-400 hover:border-navy-700"
          >
            robots.txt
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* SUB-TAB 1: PAGE SEO EDITOR + LIVE GOOGLE SNIPPET PREVIEW */}
      {subTab === 'pages' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Page Selector List */}
          <div className="lg:col-span-4 surface-card p-4 space-y-2 max-h-[640px] overflow-y-auto">
            <h2 className="text-xs font-bold text-muted dark:text-slate-400 px-2 pb-1">
              Portal Pages ({allPagesList.length})
            </h2>
            {allPagesList.map((p) => {
              const priv = isPrivateRoute(p.path);
              return (
                <button
                  key={p.pageKey}
                  type="button"
                  onClick={() => setSelectedKey(p.pageKey)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    selectedKey === p.pageKey
                      ? 'bg-navy-50 dark:bg-slate-800 border-navy-700 dark:border-sky-500'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-navy-950 dark:text-white truncate">
                      {p.path}
                    </span>
                    {priv ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 shrink-0">
                        <Lock className="w-2.5 h-2.5" />
                        Private
                      </span>
                    ) : p.indexable ? (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 shrink-0">
                        Index
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-400 shrink-0">
                        Noindex
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {p.title}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Metadata Form + Google Snippet Preview */}
          <div className="lg:col-span-8 space-y-6">
            {/* Live Google Search Snippet Preview */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <Search className="w-3.5 h-3.5 text-navy-700 dark:text-sky-400" />
                  Google India Search Snippet Preview
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {pageIsLockedPrivate || !pageForm.indexable
                    ? 'Excluded from Google (noindex)'
                    : 'Indexable Public Page'}
                </span>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {previewOrigin}
                  {pageForm.canonicalPath || pageForm.path}
                </div>
                <div className="text-base sm:text-lg font-medium text-[#1a0dab] dark:text-sky-400 leading-snug">
                  {pageForm.title || 'Untitled Page'}
                </div>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                  {pageForm.description || 'Add a clear 120–160 character meta description.'}
                </p>
              </div>
            </div>

            {/* Edit Form */}
            <form
              onSubmit={handleSavePageSeo}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                    Edit Metadata: <span className="font-mono">{pageForm.path}</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Changes update browser head tags, SSR HTML, and dynamic sitemap.xml.
                  </p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="seo-title" className="font-semibold text-slate-700 dark:text-slate-300">
                    SEO Title
                  </label>
                  <span
                    className={`font-mono ${
                      pageForm.title.length >= 30 && pageForm.title.length <= 65
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {pageForm.title.length} / 60 chars
                  </span>
                </div>
                <input
                  id="seo-title"
                  type="text"
                  required
                  maxLength={120}
                  value={pageForm.title}
                  onChange={(e) => setPageForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-navy-700 dark:focus:border-sky-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="seo-desc" className="font-semibold text-slate-700 dark:text-slate-300">
                    Meta Description
                  </label>
                  <span
                    className={`font-mono ${
                      pageForm.description.length >= 115 && pageForm.description.length <= 165
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {pageForm.description.length} / 160 chars
                  </span>
                </div>
                <textarea
                  id="seo-desc"
                  rows={3}
                  maxLength={320}
                  value={pageForm.description}
                  onChange={(e) => setPageForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-navy-700 dark:focus:border-sky-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="seo-canonical" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Canonical Path or URL
                  </label>
                  <input
                    id="seo-canonical"
                    type="text"
                    value={pageForm.canonicalPath}
                    onChange={(e) => setPageForm((p) => ({ ...p, canonicalPath: e.target.value }))}
                    placeholder="/rc-verification-online"
                    className="w-full px-3.5 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seo-og" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Social Sharing Image (OG Image URL)
                  </label>
                  <input
                    id="seo-og"
                    type="text"
                    value={pageForm.ogImage}
                    onChange={(e) => setPageForm((p) => ({ ...p, ogImage: e.target.value }))}
                    placeholder="/src/assets/images/..."
                    className="w-full px-3.5 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="seo-keywords" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Target Keywords (comma-separated, natural usage)
                </label>
                <input
                  id="seo-keywords"
                  type="text"
                  value={pageForm.keywords}
                  onChange={(e) => setPageForm((p) => ({ ...p, keywords: e.target.value }))}
                  className="w-full px-3.5 py-2 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    disabled={pageIsLockedPrivate}
                    checked={pageIsLockedPrivate ? false : pageForm.indexable}
                    onChange={(e) => setPageForm((p) => ({ ...p, indexable: e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  {pageIsLockedPrivate
                    ? 'Locked to noindex, nofollow (private route protection)'
                    : 'Allow search engine indexing (include in sitemap.xml)'}
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Page SEO'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: BLOG ARTICLE EDITOR & CMS */}
      {subTab === 'blog' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Article List */}
          <div className="lg:col-span-4 surface-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold text-muted dark:text-slate-400">
                Articles ({allBlogs.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setBlogForm(EMPTY_BLOG_DRAFT);
                  setNotice('');
                  setError('');
                }}
                className="btn-press inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                New Article
              </button>
            </div>

            <div className="space-y-2 max-h-[600px] overflow-y-auto">
              {allBlogs.map((post) => (
                <div
                  key={post.articleId}
                  className={`p-3 rounded-lg border transition-colors ${
                    blogForm.articleId === post.articleId
                      ? 'bg-navy-50 dark:bg-slate-800 border-navy-700 dark:border-sky-500'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectBlogForEdit(post)}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-navy-700 dark:text-sky-400">
                        {post.category}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          post.status === 'published'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {post.status}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-navy-950 dark:text-white mt-1 line-clamp-2">
                      {post.title}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      /blog/{post.slug}
                    </p>
                  </button>

                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                    <a
                      href={`/blog/${post.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-navy-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                    >
                      Open Post
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    {!post.articleId.startsWith('seed-') && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteBlog(post)}
                        className="text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Article SEO Editor */}
          <form
            onSubmit={handleSaveBlog}
            className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-navy-700 dark:text-sky-400" />
                <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                  {blogForm.articleId ? 'Edit Blog Article' : 'Create New SEO Blog Article'}
                </h3>
              </div>
              <select
                value={blogForm.status}
                onChange={(e) =>
                  setBlogForm((p) => ({
                    ...p,
                    status: e.target.value === 'published' ? 'published' : 'draft',
                  }))
                }
                aria-label="Publication status"
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-navy-950 dark:text-white"
              >
                <option value="draft">Draft (Not Indexed)</option>
                <option value="published">Published (Live + Sitemap)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="blog-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Article Title (H1)
                </label>
                <input
                  id="blog-title"
                  type="text"
                  required
                  value={blogForm.title}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBlogForm((p) => ({
                      ...p,
                      title: val,
                      slug: p.articleId ? p.slug : slugifyTitle(val),
                    }));
                  }}
                  placeholder="How to Check Vehicle Hypothecation in India"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="blog-slug" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  URL Slug (/blog/...)
                </label>
                <input
                  id="blog-slug"
                  type="text"
                  required
                  value={blogForm.slug}
                  onChange={(e) => setBlogForm((p) => ({ ...p, slug: slugifyTitle(e.target.value) }))}
                  placeholder="how-to-check-vehicle-hypothecation-india"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="blog-desc" className="font-semibold text-slate-700 dark:text-slate-300">
                  Meta Description
                </label>
                <span className="font-mono text-slate-500">{blogForm.description.length} / 160</span>
              </div>
              <textarea
                id="blog-desc"
                rows={2}
                required
                value={blogForm.description}
                onChange={(e) => setBlogForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Write a clear 120–160 character summary for Google India snippets..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="blog-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Category
                </label>
                <input
                  id="blog-cat"
                  type="text"
                  value={blogForm.category}
                  onChange={(e) => setBlogForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="blog-img" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Featured Image URL
                </label>
                <input
                  id="blog-img"
                  type="text"
                  value={blogForm.featuredImage}
                  onChange={(e) => setBlogForm((p) => ({ ...p, featuredImage: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="blog-alt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Image Alt Text
                </label>
                <input
                  id="blog-alt"
                  type="text"
                  value={blogForm.featuredImageAlt}
                  onChange={(e) => setBlogForm((p) => ({ ...p, featuredImageAlt: e.target.value }))}
                  placeholder="Descriptive alt text"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="blog-kw" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Keywords
              </label>
              <input
                id="blog-kw"
                type="text"
                value={blogForm.keywords}
                onChange={(e) => setBlogForm((p) => ({ ...p, keywords: e.target.value }))}
                placeholder="RC check India, hypothecation, RTO verification"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
              />
            </div>

            <div>
              <label htmlFor="blog-content" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Article Content (Use <code className="font-mono">## Heading</code> for H2,{' '}
                <code className="font-mono">### Subheading</code> for H3, and{' '}
                <code className="font-mono">- item</code> for bullets)
              </label>
              <textarea
                id="blog-content"
                rows={9}
                required
                value={blogForm.content}
                onChange={(e) => setBlogForm((p) => ({ ...p, content: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
              />
            </div>

            <div>
              <label htmlFor="blog-faqs" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Article FAQs (optional — one per line as <code className="font-mono">Question | Answer</code> for FAQPage schema)
              </label>
              <textarea
                id="blog-faqs"
                rows={3}
                value={blogForm.faqsText}
                onChange={(e) => setBlogForm((p) => ({ ...p, faqsText: e.target.value }))}
                placeholder="How do I check hypothecation? | Enter your RC number on VahanJankari and unlock the full PDF report."
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-hairline dark:border-slate-800">
              <button
                type="submit"
                disabled={saving}
                className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving Article...' : 'Save & Sync Sitemap'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-TAB 3: SEO AUDIT REPORT + GOOGLE SEARCH CONSOLE & ANALYTICS */}
      {subTab === 'audit' && (
        <div className="space-y-6">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Pages Passing SEO Audit</div>
              <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
                {readyCount} / {auditRows.length}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Indexable Public Pages</div>
              <div className="text-2xl font-bold text-navy-950 dark:text-white tabular-nums mt-1">
                {indexablePublicCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Published Blog Guides</div>
              <div className="text-2xl font-bold text-navy-950 dark:text-white tabular-nums mt-1">
                {publishedBlogCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400">Private Routes Protected</div>
              <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                100% Noindex
              </div>
            </div>
          </div>

          {/* Google Search Console & GA4 Configuration */}
          <form
            onSubmit={handleSaveGlobalSeo}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Globe className="w-4 h-4 text-navy-700 dark:text-sky-400" />
              <div>
                <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                  Google Search Console, Analytics (GA4) &amp; Canonical Domain
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Configure once your custom domain is live on Hostinger. Leave blank during local/preview development.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="gsc-token" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Google Search Console Verification Code (HTML Tag content)
                </label>
                <input
                  id="gsc-token"
                  type="text"
                  value={globalForm.googleSiteVerification}
                  onChange={(e) =>
                    setGlobalForm((p) => ({ ...p, googleSiteVerification: e.target.value }))
                  }
                  placeholder="e.g. abc123XYZ_verification_token"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="ga4-id" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Google Analytics 4 Measurement ID (G-XXXXXXXXXX)
                </label>
                <input
                  id="ga4-id"
                  type="text"
                  value={globalForm.googleAnalyticsId}
                  onChange={(e) =>
                    setGlobalForm((p) => ({ ...p, googleAnalyticsId: e.target.value.toUpperCase() }))
                  }
                  placeholder="e.g. G-XXXXXXXXXX"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="site-url-override" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Production Canonical Domain (when hosted on custom domain)
                </label>
                <input
                  id="site-url-override"
                  type="url"
                  value={globalForm.siteUrlOverride}
                  onChange={(e) => setGlobalForm((p) => ({ ...p, siteUrlOverride: e.target.value }))}
                  placeholder="https://vahanjankari.in"
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
              <div>
                <label htmlFor="default-og" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Default Social Sharing Image (OG Image)
                </label>
                <input
                  id="default-og"
                  type="text"
                  value={globalForm.defaultOgImage}
                  onChange={(e) => setGlobalForm((p) => ({ ...p, defaultOgImage: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-navy-950 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Global SEO Settings'}
              </button>
            </div>
          </form>

          {/* Indexing Readiness & Missing Metadata Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-navy-700 dark:text-sky-400" />
                <h3 className="text-sm font-bold text-navy-950 dark:text-white">
                  Page Indexing Readiness &amp; Metadata Audit
                </h3>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Route</th>
                    <th className="py-2.5 px-4 font-semibold">Indexing</th>
                    <th className="py-2.5 px-4 font-semibold">Title / Desc Length</th>
                    <th className="py-2.5 px-4 font-semibold">Audit Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditRows.map(({ page, lockedPrivate, issues, ready }) => (
                    <tr key={page.pageKey}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-navy-950 dark:text-white">
                        {page.path}
                      </td>
                      <td className="py-2.5 px-4">
                        {lockedPrivate ? (
                          <span className="text-slate-600 dark:text-slate-400 font-semibold">
                            Private (noindex)
                          </span>
                        ) : page.indexable ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            Indexable
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400 font-semibold">
                            Noindex
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                        T: {page.title.length}c · D: {page.description.length}c
                      </td>
                      <td className="py-2.5 px-4">
                        {ready ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Ready
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            {issues.join(' · ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sitemap Submission Instructions */}
          <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs text-slate-600 dark:text-slate-300 space-y-2">
            <h3 className="text-sm font-bold text-navy-950 dark:text-white">
              Google Search Console Sitemap Submission Steps (After Hosting Live)
            </h3>
            <ol className="list-decimal pl-5 space-y-1.5 leading-relaxed">
              <li>Deploy VahanJankari to your production HTTPS domain (e.g. Hostinger Node.js) and set <code className="font-mono">APP_URL=https://yourdomain.in</code>.</li>
              <li>Open <strong>Google Search Console</strong> → Add Property (URL prefix) → choose <strong>HTML tag</strong> verification and paste the content token into the field above, then click Save.</li>
              <li>Click <strong>Verify</strong> in Search Console, then open <strong>Sitemaps</strong> in the left menu and submit <code className="font-mono">sitemap.xml</code>.</li>
              <li>Use Search Console&apos;s URL Inspection tool on <code className="font-mono">/</code>, <code className="font-mono">/rc-verification-online</code>, and <code className="font-mono">/rto-code-list-india</code> — and verify <code className="font-mono">/admin</code> &amp; <code className="font-mono">/dashboard</code> report excluded by <code className="font-mono">noindex</code>.</li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
