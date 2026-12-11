import fs from 'fs';
import path from 'path';
import type { Request } from 'express';
import {
  DEFAULT_BLOG_ARTICLES,
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  DEFAULT_SITE_NAME,
  buildArticleSchema,
  buildOrganizationSchema,
  buildWebApplicationSchema,
  getDefaultSeoForPath,
  isPrivateRoute,
  normalizeSeoPath,
  resolveAbsoluteUrl,
  safeJsonLdStringify,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../shared/seoConfig.ts';

interface ServerSeoStore {
  pages: Record<string, SeoPageConfig>;
  blogs: BlogArticleRecord[];
  settings: SeoGlobalSettings;
  updatedAtIso: string;
}

const SEO_CACHE_DIR = process.env.VERCEL
  ? path.join('/tmp', 'vahanjankari-uploads')
  : path.resolve(process.cwd(), 'uploads');
const SEO_CACHE_FILE = path.join(SEO_CACHE_DIR, 'seo-store.json');

let store: ServerSeoStore = loadInitialStore();

function loadInitialStore(): ServerSeoStore {
  const initial: ServerSeoStore = {
    pages: Object.fromEntries(DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p])),
    blogs: [...DEFAULT_BLOG_ARTICLES],
    settings: { ...DEFAULT_SEO_GLOBAL_SETTINGS },
    updatedAtIso: new Date().toISOString(),
  };
  try {
    if (fs.existsSync(SEO_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SEO_CACHE_FILE, 'utf-8')) as Partial<ServerSeoStore>;
      if (parsed.pages && typeof parsed.pages === 'object') {
        initial.pages = { ...initial.pages, ...parsed.pages };
      }
      if (Array.isArray(parsed.blogs)) {
        initial.blogs = parsed.blogs;
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        initial.settings = { ...initial.settings, ...parsed.settings };
      }
      if (typeof parsed.updatedAtIso === 'string') {
        initial.updatedAtIso = parsed.updatedAtIso;
      }
    }
  } catch {
    // Fall back safely to defaults
  }
  return initial;
}

function persistStore(): void {
  try {
    fs.mkdirSync(SEO_CACHE_DIR, { recursive: true });
    fs.writeFileSync(SEO_CACHE_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // Ignore disk write issues on ephemeral environments
  }
}

export function syncServerSeoStore(payload: {
  pages?: Record<string, SeoPageConfig>;
  blogs?: BlogArticleRecord[];
  settings?: Partial<SeoGlobalSettings>;
}): void {
  if (payload.pages && typeof payload.pages === 'object') {
    const merged: Record<string, SeoPageConfig> = Object.fromEntries(
      DEFAULT_SEO_PAGES.map((p) => [p.pageKey, p]),
    );
    for (const [key, value] of Object.entries(payload.pages)) {
      if (!value || typeof value.path !== 'string') continue;
      const cleanPath = normalizeSeoPath(value.path);
      // Never allow private routes to be marked indexable
      const forceNoindex = isPrivateRoute(cleanPath);
      merged[key] = {
        ...value,
        pageKey: key,
        path: cleanPath,
        indexable: forceNoindex ? false : Boolean(value.indexable),
      };
    }
    store.pages = merged;
  }

  if (Array.isArray(payload.blogs)) {
    const bySlug = new Map<string, BlogArticleRecord>();
    for (const seed of DEFAULT_BLOG_ARTICLES) {
      bySlug.set(seed.slug, seed);
    }
    for (const post of payload.blogs) {
      if (post && typeof post.slug === 'string' && post.slug.trim()) {
        bySlug.set(post.slug.trim(), post);
      }
    }
    store.blogs = Array.from(bySlug.values());
  }

  if (payload.settings && typeof payload.settings === 'object') {
    store.settings = {
      ...store.settings,
      ...payload.settings,
    };
  }

  store.updatedAtIso = new Date().toISOString();
  persistStore();
}

export function resolveSiteOrigin(req: Request): string {
  const override = (store.settings.siteUrlOverride || '').trim();
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(override)) {
    return override.replace(/\/+$/, '');
  }
  const envUrl = (process.env.APP_URL || '').trim();
  if (/^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // ignore invalid APP_URL
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRobotsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, '');
  return [
    '# VahanJankari Robots Configuration',
    '# Private dashboards, admin console, payment orders, and citizen lookup URLs are strictly excluded.',
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /dashboard',
    'Disallow: /dashboard/',
    'Disallow: /payment/',
    'Disallow: /api/',
    'Disallow: /vehicle-check?*',
    'Disallow: /driving-licence?*',
    'Disallow: /echallan?*',
    'Disallow: /fastag?*',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapXml(origin: string): string {
  const base = origin.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const entries: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];
  const seen = new Set<string>();

  for (const page of Object.values(store.pages)) {
    if (!page.indexable) continue;
    if (isPrivateRoute(page.path)) continue;
    const loc = resolveAbsoluteUrl(base, page.canonicalPath || page.path);
    if (seen.has(loc)) continue;
    seen.add(loc);
    entries.push({
      loc,
      lastmod: today,
      changefreq: page.changefreq || 'weekly',
      priority: page.priority || '0.7',
    });
  }

  for (const post of store.blogs) {
    if (post.status !== 'published') continue;
    const postPath = `/blog/${post.slug}`;
    const loc = resolveAbsoluteUrl(base, postPath);
    if (seen.has(loc)) continue;
    seen.add(loc);
    entries.push({
      loc,
      lastmod: (post.updatedAtIso || post.publishedAtIso || today).slice(0, 10),
      changefreq: 'monthly',
      priority: '0.8',
    });
  }

  const urlsXml = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n    <lastmod>${escapeXml(e.lastmod)}</lastmod>\n    <changefreq>${escapeXml(e.changefreq)}</changefreq>\n    <priority>${escapeXml(e.priority)}</priority>\n  </url>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;
}

export function injectServerSeoHead(
  htmlTemplate: string,
  reqPath: string,
  reqSearch: string,
  origin: string,
): { html: string; noindex: boolean } {
  const normalizedPath = normalizeSeoPath(reqPath);
  const routePrivate = isPrivateRoute(normalizedPath, reqSearch);

  let matchedBlog: BlogArticleRecord | undefined;
  if (normalizedPath.startsWith('/blog/')) {
    const slug = normalizedPath.slice('/blog/'.length);
    matchedBlog = store.blogs.find((b) => b.slug === slug && b.status === 'published');
  }

  const pageFromStore = Object.values(store.pages).find((p) => normalizeSeoPath(p.path) === normalizedPath);
  const defaultPage = getDefaultSeoForPath(normalizedPath);

  const title = matchedBlog
    ? `${matchedBlog.title} | ${store.settings.siteName || DEFAULT_SITE_NAME}`
    : (pageFromStore?.title || defaultPage.title).trim();
  const description = matchedBlog
    ? matchedBlog.description
    : (pageFromStore?.description || defaultPage.description).trim();
  const keywords = matchedBlog
    ? matchedBlog.keywords
    : (pageFromStore?.keywords || defaultPage.keywords || '').trim();

  const noindex =
    routePrivate ||
    defaultPage.indexable === false ||
    (pageFromStore ? pageFromStore.indexable === false : false);

  const canonicalUrl = resolveAbsoluteUrl(
    origin,
    matchedBlog ? `/blog/${matchedBlog.slug}` : pageFromStore?.canonicalPath || defaultPage.canonicalPath || normalizedPath,
  );
  const ogImageUrl = resolveAbsoluteUrl(
    origin,
    matchedBlog?.featuredImage ||
      pageFromStore?.ogImage ||
      defaultPage.ogImage ||
      store.settings.defaultOgImage ||
      DEFAULT_OG_IMAGE,
  );
  const ogType = matchedBlog ? 'article' : 'website';
  const robotsContent = noindex
    ? 'noindex, nofollow, noarchive'
    : 'index, follow, max-image-preview:large';

  const schemas: unknown[] = [];
  if (!noindex) {
    schemas.push(buildOrganizationSchema(origin));
    if (normalizedPath === '/') {
      schemas.push(buildWebApplicationSchema(origin));
    }
    if (matchedBlog) {
      schemas.push(buildArticleSchema(origin, matchedBlog));
    }
  }

  const gscToken = (store.settings.googleSiteVerification || '').trim();
  const gscMeta = /^[a-zA-Z0-9_\-]{10,128}$/.test(gscToken)
    ? `\n    <meta name="google-site-verification" content="${escapeHtmlAttr(gscToken)}" />`
    : '';

  const canonicalTag = noindex
    ? ''
    : `\n    <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`;

  const jsonLdTags = schemas
    .map(
      (obj) =>
        `\n    <script type="application/ld+json" data-vj-seo-ld="true">${safeJsonLdStringify(obj)}</script>`,
    )
    .join('');

  const seoHeadBlock = `<!-- VAHANJANKARI_SEO_START -->
    <title>${escapeHtmlAttr(title)}</title>
    <meta name="description" content="${escapeHtmlAttr(description)}" />${
      keywords ? `\n    <meta name="keywords" content="${escapeHtmlAttr(keywords)}" />` : ''
    }
    <meta name="robots" content="${robotsContent}" />${canonicalTag}${gscMeta}
    <meta property="og:site_name" content="${escapeHtmlAttr(store.settings.siteName || DEFAULT_SITE_NAME)}" />
    <meta property="og:type" content="${ogType}" />
    <meta property="og:locale" content="en_IN" />
    <meta property="og:title" content="${escapeHtmlAttr(title)}" />
    <meta property="og:description" content="${escapeHtmlAttr(description)}" />
    <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />
    <meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtmlAttr(title)}" />
    <meta name="twitter:description" content="${escapeHtmlAttr(description)}" />
    <meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />${jsonLdTags}
    <!-- VAHANJANKARI_SEO_END -->`;

  const replaced = htmlTemplate.replace(
    /<!-- VAHANJANKARI_SEO_START -->[\s\S]*?<!-- VAHANJANKARI_SEO_END -->/,
    seoHeadBlock,
  );

  return { html: replaced, noindex };
}
