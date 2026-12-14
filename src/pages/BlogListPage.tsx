import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Calendar, Clock } from 'lucide-react';
import {
  DEFAULT_OG_IMAGE,
  buildBreadcrumbSchema,
  buildWebPageSchema,
  getCanonicalOrigin,
} from '../../shared/seoConfig';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { SeoHead } from '../components/SeoHead';
import { PageTransition } from '../components/ui/MotionPrimitives';
import { usePortal } from '../context/PortalContext';

export function BlogListPage() {
  const { blogArticles, seoSettings } = usePortal();
  const [selectedCategory, setSelectedCategory] = useState('All');

  const publishedPosts = useMemo(
    () =>
      blogArticles
        .filter((a) => a.status === 'published')
        .sort((a, b) => (b.publishedAtIso || '').localeCompare(a.publishedAtIso || '')),
    [blogArticles],
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    publishedPosts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [publishedPosts]);

  const visiblePosts = useMemo(
    () =>
      selectedCategory === 'All'
        ? publishedPosts
        : publishedPosts.filter((p) => p.category === selectedCategory),
    [publishedPosts, selectedCategory],
  );

  const origin = getCanonicalOrigin(seoSettings.siteUrlOverride);
  const breadcrumbs = useMemo(
    () => [
      { name: 'Home', path: '/' },
      { name: 'Blog & RTO Guides', path: '/blog' },
    ],
    [],
  );

  const blogListSchemas = useMemo(
    () => [
      buildWebPageSchema(origin, {
        path: '/blog',
        title: 'VahanJankari Blog – RC, Driving Licence & RTO Guides',
        description:
          'Read practical Indian guides on RC download online, vehicle registration status checks, driving licence validity, RTO code lists, and used car inspection.',
      }),
      buildBreadcrumbSchema(origin, breadcrumbs),
    ],
    [origin, breadcrumbs],
  );

  return (
    <PageTransition className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead pageKey="blog" jsonLd={blogListSchemas} />
      <Breadcrumbs items={breadcrumbs} />

      <div className="mb-8">
        <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
          VahanJankari Knowledge Desk
        </p>
        <h1 className="font-display text-2xl sm:text-4xl font-bold text-ink dark:text-white tracking-tight">
          RC Verification, Driving Licence &amp; Indian RTO Guides
        </h1>
        <p className="text-sm sm:text-base text-muted dark:text-slate-300 mt-3 max-w-2xl leading-relaxed">
          Practical, accurate articles to help Indian motorists, used-car buyers, and fleet owners verify vehicle registrations, Driving Licences, insurance, PUC, and RTO rules.
        </p>

        {/* Category Filter */}
        <div className="flex flex-wrap items-center gap-2 mt-6">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                selectedCategory === cat
                  ? 'bg-navy-900 dark:bg-royal-600 text-white border-navy-900 dark:border-royal-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-hairline dark:border-slate-800 hover:border-royal-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {visiblePosts.length === 0 ? (
        <div className="surface-card p-10 text-center text-sm text-muted dark:text-slate-400">
          No published articles found in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-12">
          {visiblePosts.map((post) => (
            <article
              key={post.slug}
              className="surface-card surface-card-hover overflow-hidden flex flex-col"
            >
              <Link to={`/blog/${post.slug}`} className="block aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <img
                  src={post.featuredImage || DEFAULT_OG_IMAGE}
                  alt={post.featuredImageAlt || post.title}
                  loading="lazy"
                  decoding="async"
                  width={800}
                  height={450}
                  className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                />
              </Link>
              <div className="p-6 flex flex-col flex-1">
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted dark:text-slate-400 mb-2.5">
                  <span className="font-semibold text-royal-600 dark:text-blue-400">
                    {post.category || 'RTO Guide'}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {post.readingTimeMinutes || 4} min read
                  </span>
                  {post.publishedAtIso && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {new Date(post.publishedAtIso).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  )}
                </div>

                <h2 className="font-display text-lg font-bold text-ink dark:text-white leading-snug mb-2">
                  <Link
                    to={`/blog/${post.slug}`}
                    className="hover:text-royal-600 dark:hover:text-blue-400 transition-colors"
                  >
                    {post.title}
                  </Link>
                </h2>

                <p className="text-sm text-muted dark:text-slate-300 leading-relaxed flex-1">
                  {post.description}
                </p>

                <div className="pt-4 mt-4 border-t border-hairline dark:border-slate-800">
                  <Link
                    to={`/blog/${post.slug}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-royal-600 dark:text-blue-400 hover:underline"
                  >
                    Read Full Guide
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Quick Verification Guides Directory */}
      <section className="surface-card p-6 sm:p-8 bg-slate-50/70 dark:bg-slate-900/70">
        <div className="flex items-center gap-2 mb-4">
          <BookOpen className="w-4 h-4 text-royal-600 dark:text-blue-400" />
          <h2 className="font-display text-base font-bold text-ink dark:text-white">
            Explore Popular Verification Guides
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            ['/rc-verification-online', 'RC Verification Online'],
            ['/driving-licence-verification', 'Driving Licence Verification'],
            ['/vehicle-information', 'Vehicle Information India'],
            ['/rto-code-list-india', 'RTO Code List India'],
            ['/rc-status-check-guide', 'RC Status Check Guide'],
            ['/dl-status-check-guide', 'DL Status Check Guide'],
            ['/vehicle-registration-information', 'Vehicle Registration Info'],
            ['/vehicle-check', 'Live RC Download Tool'],
          ].map(([to, label]) => (
            <Link
              key={to}
              to={to}
              className="px-3.5 py-2.5 rounded-lg bg-white dark:bg-slate-900 border border-hairline dark:border-slate-800 font-semibold text-ink dark:text-slate-200 hover:border-royal-600 dark:hover:border-blue-500 transition-colors flex items-center justify-between gap-2"
            >
              <span>{label}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0 text-royal-600 dark:text-blue-400" />
            </Link>
          ))}
        </div>
      </section>
    </PageTransition>
  );
}
