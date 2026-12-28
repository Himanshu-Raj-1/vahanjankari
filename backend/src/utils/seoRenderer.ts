import {
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_GLOBAL_SETTINGS,
  DEFAULT_SEO_PAGES,
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildOrganizationSchema,
  buildWebPageSchema,
  buildWebSiteSchema,
  getCanonicalOrigin,
  getDefaultSeoPageByPath,
  isPrivateRoute,
  normalizeSeoPath,
  resolveAbsoluteUrl,
  type BlogArticleRecord,
  type SeoGlobalSettings,
  type SeoPageConfig,
} from '../../../shared/seoConfig.js';
import {
  getSeoGlobalRepo,
  getSeoPagesRepo,
  listBlogPostsRepo,
} from '../repositories/portalRepository.js';

const SEO_START_MARKER = '<!-- VAHANJANKARI_SEO_START -->';
const SEO_END_MARKER = '<!-- VAHANJANKARI_SEO_END -->';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(schema: Record<string, unknown>): string {
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}

export interface ResolvedServerSeo {
  title: string;
  description: string;
  keywords: string;
  robots: string;
  canonicalUrl: string;
  ogType: 'website' | 'article';
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  ogImageAlt: string;
  siteName: string;
  googleSiteVerification: string;
  schemas: Array<Record<string, unknown>>;
}

export async function resolveSeoForPath(requestPath: string): Promise<ResolvedServerSeo> {
  const normalizedPath = normalizeSeoPath(requestPath);
  const [globalSettings, pagesMap] = await Promise.all([
    getSeoGlobalRepo().catch(() => DEFAULT_SEO_GLOBAL_SETTINGS),
    getSeoPagesRepo().catch(() => ({} as Record<string, SeoPageConfig>)),
  ]);

  const settings: SeoGlobalSettings = {
    ...DEFAULT_SEO_GLOBAL_SETTINGS,
    ...globalSettings,
  };
  const homeDefault = DEFAULT_SEO_PAGES[0];
  const origin = getCanonicalOrigin(settings.siteUrlOverride);
  const siteName = settings.siteName || 'VahanJankari';

  // 1. Private / Auth / Payment / Admin / Partner Panel routes -> strict noindex, nofollow
  if (isPrivateRoute(normalizedPath)) {
    const canonicalUrl = `${origin}${normalizedPath}`;
    return {
      title: `Account & Portal | ${siteName}`,
      description: 'Secure account, payment, and verification dashboard on VahanJankari.',
      keywords: '',
      robots: 'noindex, nofollow, noarchive',
      canonicalUrl,
      ogType: 'website',
      ogTitle: `Account & Portal | ${siteName}`,
      ogDescription: 'Secure account, payment, and verification dashboard on VahanJankari.',
      ogImage: resolveAbsoluteUrl(origin, DEFAULT_OG_IMAGE),
      ogImageAlt: `${siteName} Portal`,
      siteName,
      googleSiteVerification: settings.googleSiteVerification || '',
      schemas: [],
    };
  }

  // 2. Dynamic Blog Post (/blog/:slug)
  if (normalizedPath.startsWith('/blog/') && normalizedPath.length > '/blog/'.length) {
    const slug = decodeURIComponent(normalizedPath.slice('/blog/'.length)).split('/')[0];
    let article: BlogArticleRecord | null = null;
    try {
      const posts = await listBlogPostsRepo(true);
      article = posts.find((p) => p.slug === slug && p.status === 'published') || null;
    } catch {
      article = null;
    }

    if (article) {
      const title = `${article.title} | ${siteName}`;
      const description = article.description;
      const canonicalUrl = `${origin}/blog/${article.slug}`;
      const ogImage = resolveAbsoluteUrl(origin, article.featuredImage || DEFAULT_OG_IMAGE);
      const schemas: Array<Record<string, unknown>> = [
        buildArticleSchema(origin, article, siteName),
        buildBreadcrumbSchema(origin, [
          { name: 'Home', path: '/' },
          { name: 'Blog', path: '/blog' },
          { name: article.title, path: `/blog/${article.slug}` },
        ]),
      ];
      if (article.faqs && article.faqs.length > 0) {
        schemas.push(buildFaqSchema(article.faqs));
      }

      return {
        title,
        description,
        keywords: article.keywords || '',
        robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
        canonicalUrl,
        ogType: 'article',
        ogTitle: title,
        ogDescription: description,
        ogImage,
        ogImageAlt: article.featuredImageAlt || article.title,
        siteName,
        googleSiteVerification: settings.googleSiteVerification || '',
        schemas,
      };
    }

    return {
      title: `Article Not Found | ${siteName} Blog`,
      description: 'The requested VahanJankari guide is unavailable. Explore our RC, DL, and RTO guides.',
      keywords: '',
      robots: 'noindex, follow',
      canonicalUrl: `${origin}/blog`,
      ogType: 'website',
      ogTitle: `${siteName} Blog`,
      ogDescription: 'Explore Indian RC, Driving Licence, and RTO guides on VahanJankari.',
      ogImage: resolveAbsoluteUrl(origin, DEFAULT_OG_IMAGE),
      ogImageAlt: `${siteName} Blog`,
      siteName,
      googleSiteVerification: settings.googleSiteVerification || '',
      schemas: [],
    };
  }

  // 3. Known public SEO pages
  const matchedPage =
    Object.values(pagesMap).find((p) => normalizeSeoPath(p.path) === normalizedPath) ||
    getDefaultSeoPageByPath(normalizedPath);

  if (matchedPage) {
    const canonicalPath = normalizeSeoPath(matchedPage.canonicalPath || matchedPage.path);
    const canonicalUrl = canonicalPath === '/' ? `${origin}/` : `${origin}${canonicalPath}`;
    const ogImage = resolveAbsoluteUrl(
      origin,
      matchedPage.ogImage || settings.defaultOgImage || DEFAULT_OG_IMAGE,
    );
    const title = matchedPage.title || homeDefault.title;
    const description = matchedPage.description || homeDefault.description;

    const schemas: Array<Record<string, unknown>> = [
      buildWebPageSchema(origin, { path: canonicalPath, title, description }),
    ];

    if (canonicalPath === '/') {
      schemas.unshift(
        buildOrganizationSchema(origin, siteName),
        buildWebSiteSchema(origin, siteName),
      );
    } else {
      schemas.push(
        buildBreadcrumbSchema(origin, [
          { name: 'Home', path: '/' },
          { name: matchedPage.label || title, path: canonicalPath },
        ]),
      );
    }

    return {
      title,
      description,
      keywords: matchedPage.keywords || homeDefault.keywords,
      robots: matchedPage.indexable
        ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
        : 'noindex, nofollow',
      canonicalUrl,
      ogType: matchedPage.pageType === 'article' ? 'article' : 'website',
      ogTitle: title,
      ogDescription: description,
      ogImage,
      ogImageAlt: title,
      siteName,
      googleSiteVerification: settings.googleSiteVerification || '',
      schemas,
    };
  }

  // 4. Unknown route -> soft-404 protection
  return {
    title: homeDefault.title,
    description: homeDefault.description,
    keywords: homeDefault.keywords,
    robots: 'noindex, follow',
    canonicalUrl: `${origin}/`,
    ogType: 'website',
    ogTitle: homeDefault.title,
    ogDescription: homeDefault.description,
    ogImage: resolveAbsoluteUrl(origin, settings.defaultOgImage || DEFAULT_OG_IMAGE),
    ogImageAlt: homeDefault.title,
    siteName,
    googleSiteVerification: settings.googleSiteVerification || '',
    schemas: [],
  };
}

export function renderSeoHeadBlock(seo: ResolvedServerSeo): string {
  const lines: string[] = [
    SEO_START_MARKER,
    `    <title>${escapeHtml(seo.title)}</title>`,
    `    <meta name="description" content="${escapeHtml(seo.description)}" />`,
  ];

  if (seo.keywords) {
    lines.push(`    <meta name="keywords" content="${escapeHtml(seo.keywords)}" />`);
  }

  lines.push(`    <meta name="robots" content="${escapeHtml(seo.robots)}" />`);

  if (seo.googleSiteVerification) {
    lines.push(
      `    <meta name="google-site-verification" content="${escapeHtml(seo.googleSiteVerification)}" />`,
    );
  }

  lines.push(`    <link rel="canonical" href="${escapeHtml(seo.canonicalUrl)}" />`);
  lines.push(`    <meta property="og:type" content="${escapeHtml(seo.ogType)}" />`);
  lines.push(`    <meta property="og:site_name" content="${escapeHtml(seo.siteName)}" />`);
  lines.push('    <meta property="og:locale" content="en_IN" />');
  lines.push('    <meta property="og:locale:alternate" content="hi_IN" />');
  lines.push(`    <meta property="og:title" content="${escapeHtml(seo.ogTitle)}" />`);
  lines.push(`    <meta property="og:description" content="${escapeHtml(seo.ogDescription)}" />`);
  lines.push(`    <meta property="og:url" content="${escapeHtml(seo.canonicalUrl)}" />`);
  lines.push(`    <meta property="og:image" content="${escapeHtml(seo.ogImage)}" />`);
  lines.push('    <meta property="og:image:width" content="1200" />');
  lines.push('    <meta property="og:image:height" content="630" />');
  lines.push(`    <meta property="og:image:alt" content="${escapeHtml(seo.ogImageAlt)}" />`);
  lines.push('    <meta name="twitter:card" content="summary_large_image" />');
  lines.push(`    <meta name="twitter:title" content="${escapeHtml(seo.ogTitle)}" />`);
  lines.push(`    <meta name="twitter:description" content="${escapeHtml(seo.ogDescription)}" />`);
  lines.push(`    <meta name="twitter:image" content="${escapeHtml(seo.ogImage)}" />`);

  for (const schema of seo.schemas) {
    lines.push(
      `    <script type="application/ld+json" data-seo-ssr-ld="true">${safeJsonLd(schema)}</script>`,
    );
  }

  lines.push(`    ${SEO_END_MARKER}`);
  return lines.join('\n');
}

export async function injectSeoIntoHtmlWithMeta(
  htmlTemplate: string,
  requestPath: string,
): Promise<{ html: string; seo: ResolvedServerSeo }> {
  const seo = await resolveSeoForPath(requestPath);
  const startIdx = htmlTemplate.indexOf(SEO_START_MARKER);
  const endIdx = htmlTemplate.indexOf(SEO_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return { html: htmlTemplate, seo };
  }

  const headBlock = renderSeoHeadBlock(seo);
  const html =
    htmlTemplate.slice(0, startIdx) +
    headBlock +
    htmlTemplate.slice(endIdx + SEO_END_MARKER.length);
  return { html, seo };
}

export async function injectSeoIntoHtml(htmlTemplate: string, requestPath: string): Promise<string> {
  const { html } = await injectSeoIntoHtmlWithMeta(htmlTemplate, requestPath);
  return html;
}
