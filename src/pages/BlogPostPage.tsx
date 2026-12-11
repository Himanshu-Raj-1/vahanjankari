import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Calendar, Clock, FileText, User } from 'lucide-react';
import {
  DEFAULT_OG_IMAGE,
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
} from '../../shared/seoConfig';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { SeoHead } from '../components/SeoHead';
import { PageTransition } from '../components/ui/MotionPrimitives';
import { usePortal } from '../context/PortalContext';

/**
 * Safely renders structured plain text with ## H2, ### H3, and "- " bullet lists
 * without ever using dangerouslySetInnerHTML.
 */
function ArticleBody({ content }: { content: string }) {
  const blocks = content.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);

  return (
    <div className="space-y-5 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.startsWith('### ')) {
          return (
            <h3 key={idx} className="text-base sm:text-lg font-bold text-navy-950 dark:text-white pt-2">
              {block.slice(4).trim()}
            </h3>
          );
        }
        if (block.startsWith('## ')) {
          return (
            <h2 key={idx} className="text-lg sm:text-xl font-bold text-navy-950 dark:text-white pt-3">
              {block.slice(3).trim()}
            </h2>
          );
        }

        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const allBullets = lines.length > 0 && lines.every((l) => l.startsWith('- ') || l.startsWith('* '));
        if (allBullets) {
          return (
            <ul key={idx} className="list-disc pl-6 space-y-2">
              {lines.map((line, lIdx) => (
                <li key={lIdx}>{line.slice(2).trim()}</li>
              ))}
            </ul>
          );
        }

        // Mixed heading + bullets within a single block
        if (lines.length > 1 && lines[0].startsWith('## ')) {
          const restBullets = lines.slice(1).filter((l) => l.startsWith('- ') || l.startsWith('* '));
          const restText = lines.slice(1).filter((l) => !l.startsWith('- ') && !l.startsWith('* '));
          return (
            <div key={idx} className="space-y-3 pt-2">
              <h2 className="text-lg sm:text-xl font-bold text-navy-950 dark:text-white">
                {lines[0].slice(3).trim()}
              </h2>
              {restText.length > 0 && <p>{restText.join(' ')}</p>}
              {restBullets.length > 0 && (
                <ul className="list-disc pl-6 space-y-2">
                  {restBullets.map((line, lIdx) => (
                    <li key={lIdx}>{line.slice(2).trim()}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        }

        return <p key={idx}>{block}</p>;
      })}
    </div>
  );
}

export function BlogPostPage() {
  const { slug } = useParams<{ slug: string }>();
  const { blogArticles } = usePortal();

  const article = useMemo(
    () => blogArticles.find((a) => a.slug === slug && a.status === 'published'),
    [blogArticles, slug],
  );

  const related = useMemo(
    () =>
      blogArticles
        .filter((a) => a.status === 'published' && a.slug !== slug)
        .slice(0, 3),
    [blogArticles, slug],
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vahanjankari.in';

  if (!article) {
    return (
      <PageTransition className="max-w-3xl mx-auto px-4 py-16 text-center">
        <SeoHead
          title="Article Not Found | VahanJankari Blog"
          description="The requested VahanJankari RTO guide could not be found."
          noindex
        />
        <div className="surface-card p-10 space-y-4">
          <h1 className="font-display text-2xl font-bold text-ink dark:text-white">Article Not Found</h1>
          <p className="text-sm text-muted dark:text-slate-300">
            This guide may have been moved or is currently unpublished.
          </p>
          <Link
            to="/blog"
            className="btn-press inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Browse All VahanJankari Guides
          </Link>
        </div>
      </PageTransition>
    );
  }

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Blog', path: '/blog' },
    { name: article.title, path: `/blog/${article.slug}` },
  ];

  const schemas: Array<Record<string, unknown>> = [
    buildArticleSchema(origin, article),
    buildBreadcrumbSchema(origin, breadcrumbs),
  ];
  if (article.faqs && article.faqs.length > 0) {
    schemas.push(buildFaqSchema(article.faqs));
  }

  return (
    <PageTransition className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <SeoHead
        title={`${article.title} | VahanJankari`}
        description={article.description}
        keywords={article.keywords}
        canonicalPath={`/blog/${article.slug}`}
        ogImage={article.featuredImage || DEFAULT_OG_IMAGE}
        ogType="article"
        jsonLd={schemas}
      />

      <Breadcrumbs items={breadcrumbs} />

      <article className="surface-card overflow-hidden">
        <div className="aspect-[16/8] bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <img
            src={article.featuredImage || DEFAULT_OG_IMAGE}
            alt={article.featuredImageAlt || article.title}
            width={1200}
            height={600}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="p-6 sm:p-10 space-y-6">
          <header className="border-b border-hairline dark:border-slate-800 pb-6">
            <p className="text-xs font-semibold text-royal-600 dark:text-blue-400 mb-2">
              {article.category || 'Indian RTO Guide'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-ink dark:text-white tracking-tight leading-tight">
              {article.title}
            </h1>
            <p className="text-sm text-muted dark:text-slate-300 mt-3 leading-relaxed">
              {article.description}
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted dark:text-slate-400 mt-4">
              <span className="inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" />
                {article.author || 'VahanJankari Editorial Desk'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                {article.readingTimeMinutes || 4} min read
              </span>
              {article.publishedAtIso && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  Published{' '}
                  {new Date(article.publishedAtIso).toLocaleDateString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              )}
            </div>
          </header>

          <ArticleBody content={article.content} />

          {/* Embedded Verification CTA */}
          <div className="mt-8 p-6 rounded-xl bg-navy-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-navy-800">
            <div>
              <h2 className="font-display text-base font-bold">Need to Verify an RC or Driving Licence Now?</h2>
              <p className="text-xs text-slate-300 mt-1">
                Start with a free masked preview and unlock full downloadable PDF reports for ₹40.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <Link
                to="/vehicle-check"
                className="btn-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-navy-950 bg-white hover:bg-slate-100 rounded-lg transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                RC Download
              </Link>
              <Link
                to="/driving-licence"
                className="btn-press inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-royal-600 hover:bg-royal-700 rounded-lg transition-colors"
              >
                DL Download
              </Link>
            </div>
          </div>

          {/* Article FAQs */}
          {article.faqs && article.faqs.length > 0 && (
            <section className="pt-6 border-t border-hairline dark:border-slate-800 space-y-4">
              <h2 className="font-display text-lg font-bold text-ink dark:text-white">
                Frequently Asked Questions
              </h2>
              <div className="space-y-4">
                {article.faqs.map((faq) => (
                  <div
                    key={faq.question}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-hairline dark:border-slate-800"
                  >
                    <h3 className="text-sm font-bold text-ink dark:text-white">
                      {faq.question}
                    </h3>
                    <p className="text-sm text-muted dark:text-slate-300 mt-1.5 leading-relaxed">
                      {faq.answer}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </article>

      {/* Related Guides */}
      {related.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-lg font-bold text-ink dark:text-white mb-4">
            More VahanJankari Guides
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {related.map((item) => (
              <Link
                key={item.slug}
                to={`/blog/${item.slug}`}
                className="surface-card surface-card-hover p-4 flex flex-col justify-between"
              >
                <div>
                  <span className="text-[11px] font-semibold text-royal-600 dark:text-blue-400">
                    {item.category}
                  </span>
                  <h3 className="font-display text-sm font-bold text-ink dark:text-white mt-1 leading-snug">
                    {item.title}
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-royal-600 dark:text-blue-400 mt-3">
                  Read Guide
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </PageTransition>
  );
}
