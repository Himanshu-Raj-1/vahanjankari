import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { usePortal } from '../context/PortalContext';
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_SEO_PAGES,
  getCanonicalOrigin,
  getDefaultSeoPageByKey,
  getDefaultSeoPageByPath,
  isPrivateRoute,
  normalizeSeoPath,
  resolveAbsoluteUrl,
} from '../../shared/seoConfig';

export interface SeoHeadProps {
  pageKey?: string;
  title?: string;
  description?: string;
  keywords?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  canonicalPath?: string;
  noindex?: boolean;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (!content) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function SeoHead({
  pageKey,
  title,
  description,
  keywords,
  ogTitle,
  ogDescription,
  ogImage,
  ogType = 'website',
  canonicalPath,
  noindex,
  jsonLd,
}: SeoHeadProps) {
  const { pathname } = useLocation();
  const { seoSettings, seoPages } = usePortal();

  const normalizedPath = normalizeSeoPath(pathname);
  const dynamicPage =
    (pageKey && seoPages[pageKey]) ||
    Object.values(seoPages).find((p) => normalizeSeoPath(p.path) === normalizedPath) ||
    (pageKey && getDefaultSeoPageByKey(pageKey)) ||
    getDefaultSeoPageByPath(normalizedPath);

  const homeDefault = DEFAULT_SEO_PAGES[0];

  const shouldNoIndex =
    typeof noindex === 'boolean'
      ? noindex
      : isPrivateRoute(normalizedPath) || (dynamicPage ? !dynamicPage.indexable : false);

  const resolvedTitle = title || dynamicPage?.title || homeDefault.title;
  const resolvedDescription =
    description || dynamicPage?.description || homeDefault.description;
  const resolvedKeywords =
    keywords || dynamicPage?.keywords || homeDefault.keywords;

  const siteOrigin = getCanonicalOrigin(seoSettings.siteUrlOverride);
  const resolvedCanonicalPath = normalizeSeoPath(
    canonicalPath || dynamicPage?.canonicalPath || normalizedPath,
  );
  const canonicalUrl =
    resolvedCanonicalPath === '/' ? `${siteOrigin}/` : `${siteOrigin}${resolvedCanonicalPath}`;

  const rawOgImage =
    ogImage || dynamicPage?.ogImage || seoSettings.defaultOgImage || DEFAULT_OG_IMAGE;
  const resolvedOgImage = resolveAbsoluteUrl(siteOrigin, rawOgImage);

  const resolvedOgTitle = ogTitle || resolvedTitle;
  const resolvedOgDescription = ogDescription || resolvedDescription;

  const serializedJsonLd = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    document.title = resolvedTitle;

    upsertMeta('name', 'description', resolvedDescription);
    if (resolvedKeywords) {
      upsertMeta('name', 'keywords', resolvedKeywords);
    }
    upsertMeta(
      'name',
      'robots',
      shouldNoIndex
        ? 'noindex, nofollow, noarchive'
        : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    );

    if (seoSettings.googleSiteVerification?.trim()) {
      upsertMeta('name', 'google-site-verification', seoSettings.googleSiteVerification.trim());
    }

    upsertLink('canonical', canonicalUrl);

    // Open Graph
    upsertMeta('property', 'og:type', ogType);
    upsertMeta('property', 'og:site_name', seoSettings.siteName || 'VahanJankari');
    upsertMeta('property', 'og:locale', 'en_IN');
    upsertMeta('property', 'og:locale:alternate', 'hi_IN');
    upsertMeta('property', 'og:title', resolvedOgTitle);
    upsertMeta('property', 'og:description', resolvedOgDescription);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:image', resolvedOgImage);
    upsertMeta('property', 'og:image:alt', resolvedOgTitle);

    // Twitter Card
    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', resolvedOgTitle);
    upsertMeta('name', 'twitter:description', resolvedOgDescription);
    upsertMeta('name', 'twitter:image', resolvedOgImage);

    // Replace both SSR and previous client JSON-LD script tags to prevent duplicates
    document.head
      .querySelectorAll('script[data-seo-ld="true"], script[data-seo-ssr-ld="true"]')
      .forEach((node) => node.remove());

    if (serializedJsonLd) {
      try {
        const parsed = JSON.parse(serializedJsonLd) as
          | Record<string, unknown>
          | Array<Record<string, unknown>>;
        const list = Array.isArray(parsed) ? parsed : [parsed];
        list.forEach((item) => {
          const script = document.createElement('script');
          script.type = 'application/ld+json';
          script.setAttribute('data-seo-ld', 'true');
          script.textContent = JSON.stringify(item);
          document.head.appendChild(script);
        });
      } catch {
        // Ignore malformed schema
      }
    }
  }, [
    resolvedTitle,
    resolvedDescription,
    resolvedKeywords,
    shouldNoIndex,
    canonicalUrl,
    ogType,
    resolvedOgTitle,
    resolvedOgDescription,
    resolvedOgImage,
    seoSettings.siteName,
    seoSettings.googleSiteVerification,
    serializedJsonLd,
  ]);

  return null;
}
