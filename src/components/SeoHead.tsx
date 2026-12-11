import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  DEFAULT_OG_IMAGE,
  DEFAULT_SITE_NAME,
  getDefaultSeoForPath,
  isPrivateRoute,
  normalizeSeoPath,
  resolveAbsoluteUrl,
  safeJsonLdStringify,
} from '../../shared/seoConfig';
import { usePortal } from '../context/PortalContext';

export interface SeoHeadProps {
  pageKey?: string;
  title?: string;
  description?: string;
  keywords?: string;
  canonicalPath?: string;
  ogImage?: string;
  ogType?: 'website' | 'article';
  noindex?: boolean;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  let tag = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!content) {
    if (tag) tag.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!href) {
    if (link) link.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function SeoHead({
  pageKey,
  title,
  description,
  keywords,
  canonicalPath,
  ogImage,
  ogType,
  noindex,
  jsonLd,
}: SeoHeadProps) {
  const location = useLocation();
  const { seoPages, seoSettings } = usePortal();

  const normalizedPath = normalizeSeoPath(location.pathname);
  const routePrivate = isPrivateRoute(normalizedPath, location.search);
  const defaultPage = getDefaultSeoForPath(normalizedPath);

  const adminOverride =
    (pageKey && seoPages[pageKey]) ||
    Object.values(seoPages).find((p) => normalizeSeoPath(p.path) === normalizedPath) ||
    null;

  const finalTitle = (adminOverride?.title || title || defaultPage.title).trim();
  const finalDesc = (adminOverride?.description || description || defaultPage.description).trim();
  const finalKeywords = (adminOverride?.keywords || keywords || defaultPage.keywords || '').trim();
  const finalOgImage = (
    adminOverride?.ogImage ||
    ogImage ||
    defaultPage.ogImage ||
    seoSettings.defaultOgImage ||
    DEFAULT_OG_IMAGE
  ).trim();
  const finalOgType = ogType || (defaultPage.pageType === 'article' ? 'article' : 'website');

  // Security & Privacy guarantee: private routes are ALWAYS noindex regardless of admin overrides
  const isNoindex =
    routePrivate ||
    noindex === true ||
    defaultPage.indexable === false ||
    (adminOverride ? adminOverride.indexable === false : false);

  const siteOrigin = (seoSettings.siteUrlOverride || window.location.origin).replace(/\/+$/, '');
  const resolvedCanonical = resolveAbsoluteUrl(
    siteOrigin,
    adminOverride?.canonicalPath || canonicalPath || defaultPage.canonicalPath || normalizedPath,
  );
  const resolvedOgImage = resolveAbsoluteUrl(siteOrigin, finalOgImage);

  useEffect(() => {
    document.title = finalTitle;
    upsertMeta('name', 'description', finalDesc);
    upsertMeta('name', 'keywords', finalKeywords);
    upsertMeta('name', 'robots', isNoindex ? 'noindex, nofollow, noarchive' : 'index, follow, max-image-preview:large');
    upsertCanonical(isNoindex ? '' : resolvedCanonical);

    upsertMeta('property', 'og:site_name', seoSettings.siteName || DEFAULT_SITE_NAME);
    upsertMeta('property', 'og:type', finalOgType);
    upsertMeta('property', 'og:locale', 'en_IN');
    upsertMeta('property', 'og:title', finalTitle);
    upsertMeta('property', 'og:description', finalDesc);
    upsertMeta('property', 'og:url', resolvedCanonical);
    upsertMeta('property', 'og:image', resolvedOgImage);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', finalTitle);
    upsertMeta('name', 'twitter:description', finalDesc);
    upsertMeta('name', 'twitter:image', resolvedOgImage);

    // Optional Google Search Console verification tag (strictly sanitized)
    const gscToken = (seoSettings.googleSiteVerification || '').trim();
    if (/^[a-zA-Z0-9_\-]{10,128}$/.test(gscToken)) {
      upsertMeta('name', 'google-site-verification', gscToken);
    }

    // Optional Google Analytics 4 snippet (strictly validated Measurement ID)
    const gaId = (seoSettings.googleAnalyticsId || '').trim().toUpperCase();
    if (/^G-[A-Z0-9]{6,20}$/.test(gaId)) {
      if (!document.getElementById('vj-ga4-script')) {
        const script = document.createElement('script');
        script.id = 'vj-ga4-script';
        script.async = true;
        script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
        document.head.appendChild(script);
      }
      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer || [];
      if (!w.gtag) {
        w.gtag = (...args: unknown[]) => {
          w.dataLayer?.push(args);
        };
        w.gtag('js', new Date());
        w.gtag('config', gaId, { anonymize_ip: true });
      } else {
        w.gtag('event', 'page_view', {
          page_path: normalizedPath,
          page_title: finalTitle,
        });
      }
    }

    // Replace page-level JSON-LD blocks cleanly
    const existing = document.head.querySelectorAll('script[data-vj-seo-ld="true"]');
    existing.forEach((node) => node.remove());

    if (!isNoindex && jsonLd) {
      const blocks = Array.isArray(jsonLd) ? jsonLd : [jsonLd];
      blocks.forEach((schemaObj) => {
        const script = document.createElement('script');
        script.type = 'application/ld+json';
        script.setAttribute('data-vj-seo-ld', 'true');
        script.textContent = safeJsonLdStringify(schemaObj);
        document.head.appendChild(script);
      });
    }
  }, [
    finalTitle,
    finalDesc,
    finalKeywords,
    finalOgType,
    isNoindex,
    resolvedCanonical,
    resolvedOgImage,
    seoSettings.siteName,
    seoSettings.googleSiteVerification,
    seoSettings.googleAnalyticsId,
    normalizedPath,
    jsonLd,
  ]);

  return null;
}
