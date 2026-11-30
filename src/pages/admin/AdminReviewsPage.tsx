import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/shared/EmptyState';
import { SearchInput } from '@/components/shared/SearchInput';
import { Button } from '@/components/ui/Button';
import {
  deleteSiteReview,
  fetchAdminReviews,
  fetchReviewSettings,
  moderateSiteReview,
  updateReviewSettings,
} from '@/features/reviews/services/reviewService';
import type {
  AdminReviewRow,
  SiteReviewDisplayMode,
} from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';
import { ROUTES } from '@/routes/paths';

const COUNT_PRESETS = [3, 6, 9, 12, 24] as const;
type FilterTab = 'all' | 'featured' | 'visible' | 'hidden';

export function AdminReviewsPage() {
  const [reviews, setReviews] = useState<AdminReviewRow[]>([]);
  const [displayMode, setDisplayMode] = useState<SiteReviewDisplayMode>('all_visible');
  const [maxDisplayCount, setMaxDisplayCount] = useState<number>(6);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    const [revRes, setRes] = await Promise.all([
      fetchAdminReviews(),
      fetchReviewSettings(),
    ]);

    if (revRes.error) {
      setError(revRes.error);
    } else {
      setReviews(revRes.reviews);
    }

    if (!setRes.error) {
      setDisplayMode(setRes.settings.display_mode);
      setMaxDisplayCount(setRes.settings.max_display_count);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const featuredCount = useMemo(
    () => reviews.filter((r) => r.is_featured && r.is_visible).length,
    [reviews],
  );
  const visibleCount = useMemo(
    () => reviews.filter((r) => r.is_visible).length,
    [reviews],
  );
  const hiddenCount = useMemo(
    () => reviews.filter((r) => !r.is_visible).length,
    [reviews],
  );

  const filteredReviews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reviews.filter((r) => {
      if (filterTab === 'featured' && !r.is_featured) return false;
      if (filterTab === 'visible' && !r.is_visible) return false;
      if (filterTab === 'hidden' && r.is_visible) return false;
      if (!q) return true;
      return (
        r.username.toLowerCase().includes(q) ||
        r.full_name.toLowerCase().includes(q) ||
        r.comment.toLowerCase().includes(q)
      );
    });
  }, [filterTab, reviews, searchQuery]);

  const handleSaveSettings = async (
    nextMode: SiteReviewDisplayMode,
    nextCount: number,
  ) => {
    setSavingSettings(true);
    setError(null);
    setFeedback(null);

    const prevMode = displayMode;
    const prevCount = maxDisplayCount;
    setDisplayMode(nextMode);
    setMaxDisplayCount(nextCount);

    const res = await updateReviewSettings(nextMode, nextCount);
    setSavingSettings(false);

    if (res.error) {
      setDisplayMode(prevMode);
      setMaxDisplayCount(prevCount);
      setError(res.error);
      return;
    }

    setFeedback(
      nextMode === 'featured_only'
        ? `Saved! Only your Chosen / Featured reviews (up to ${nextCount}) will appear on the Home & Marketplace pages.`
        : `Saved! Showing up to ${nextCount} visible reviews on the Home & Marketplace pages (with Chosen reviews pinned first).`,
    );
  };

  const handleToggleFeatured = async (rev: AdminReviewRow) => {
    setBusyId(rev.id);
    setError(null);
    const nextFeatured = !rev.is_featured;
    const res = await moderateSiteReview({
      reviewId: rev.id,
      isFeatured: nextFeatured,
      // Featuring a hidden review automatically makes it visible so it shows up
      isVisible: nextFeatured ? true : rev.is_visible,
    });
    setBusyId(null);

    if (res.error) {
      setError(res.error);
      return;
    }

    setReviews((prev) =>
      prev.map((r) =>
        r.id === rev.id
          ? {
              ...r,
              is_featured: nextFeatured,
              is_visible: nextFeatured ? true : r.is_visible,
            }
          : r,
      ),
    );
    setFeedback(
      nextFeatured
        ? `@${rev.username}'s review is now Chosen / Pinned to the top!`
        : `Removed @${rev.username}'s review from Chosen / Featured.`,
    );
  };

  const handleToggleVisible = async (rev: AdminReviewRow) => {
    setBusyId(rev.id);
    setError(null);
    const nextVisible = !rev.is_visible;
    const res = await moderateSiteReview({
      reviewId: rev.id,
      isVisible: nextVisible,
      isFeatured: nextVisible ? rev.is_featured : false,
    });
    setBusyId(null);

    if (res.error) {
      setError(res.error);
      return;
    }

    setReviews((prev) =>
      prev.map((r) =>
        r.id === rev.id
          ? {
              ...r,
              is_visible: nextVisible,
              is_featured: nextVisible ? r.is_featured : false,
            }
          : r,
      ),
    );
    setFeedback(
      nextVisible
        ? `@${rev.username}'s review is now visible on the site.`
        : `@${rev.username}'s review is now hidden from visitors.`,
    );
  };

  const handleDelete = async (rev: AdminReviewRow) => {
    if (!window.confirm(`Permanently delete review by @${rev.username}?`)) return;
    setBusyId(rev.id);
    setError(null);
    const res = await deleteSiteReview(rev.id);
    setBusyId(null);

    if (res.error) {
      setError(res.error);
      return;
    }
    setReviews((prev) => prev.filter((r) => r.id !== rev.id));
    setFeedback(`Deleted review from @${rev.username}.`);
  };

  return (
    <div className="bg-brand-black">
      <section className="border-b hairline-border bg-brand-obsidian">
        <PageContainer className="py-5 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="heading-eyebrow">Social Proof Control</p>
              <h1 className="heading-display mt-1 text-2xl text-brand-white sm:text-3xl">
                Member Reviews &amp; Featured Picks
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button to={ROUTES.home} variant="secondary" size="sm">
                View Live on Home Page
              </Button>
              <Button
                variant="subtle"
                size="sm"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
          </div>
        </PageContainer>
      </section>

      <PageContainer className="space-y-6 py-6 sm:py-8">
        {feedback && (
          <div className="flex items-center justify-between gap-3 border border-brand-gold/50 bg-brand-charcoal px-4 py-3 text-xs text-brand-cream">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-gold" />
              {feedback}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="cursor-pointer font-heading text-[10px] tracking-[0.16em] text-brand-muted uppercase hover:text-brand-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2.5 border border-rose-500/45 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Display Mode & Count Picker Card */}
        <section className="space-y-5 border border-brand-gold/45 bg-brand-charcoal/70 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-heading text-sm font-semibold tracking-[0.16em] text-brand-gold uppercase">
                1. Choose Which Reviews Show on the Website
              </h2>
              <p className="mt-1 text-xs text-brand-muted">
                Hand-pick your favorite reviews (for example your top 3) or display all approved
                reviews with your chosen ones pinned first.
              </p>
            </div>
            {savingSettings && (
              <span className="inline-flex items-center gap-1.5 text-xs text-brand-gold">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings('featured_only', maxDisplayCount)}
              className={cn(
                'cursor-pointer border p-4 text-left transition-colors',
                displayMode === 'featured_only'
                  ? 'border-brand-gold bg-brand-gold/12 text-brand-white'
                  : 'hairline-border bg-brand-black/65 text-brand-muted hover:text-brand-white',
              )}
            >
              <p className="flex items-center gap-1.5 font-heading text-xs font-semibold tracking-[0.15em] text-brand-gold uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                Show My Chosen Reviews Only ({featuredCount} Chosen)
              </p>
              <p className="mt-1 text-xs text-brand-muted">
                Only reviews where you click <strong>Choose / Pin</strong> below appear publicly on
                Home &amp; Marketplace.
              </p>
            </button>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveSettings('all_visible', maxDisplayCount)}
              className={cn(
                'cursor-pointer border p-4 text-left transition-colors',
                displayMode === 'all_visible'
                  ? 'border-brand-gold bg-brand-gold/12 text-brand-white'
                  : 'hairline-border bg-brand-black/65 text-brand-muted hover:text-brand-white',
              )}
            >
              <p className="flex items-center gap-1.5 font-heading text-xs font-semibold tracking-[0.15em] text-brand-cream uppercase">
                <Eye className="h-3.5 w-3.5 text-brand-gold" />
                Show All Visible Reviews ({visibleCount} Visible)
              </p>
              <p className="mt-1 text-xs text-brand-muted">
                Shows your Chosen reviews first at the top, followed by newest visible member
                reviews.
              </p>
            </button>
          </div>

          <div className="border-t hairline-border pt-4">
            <p className="font-heading text-xs font-semibold tracking-[0.16em] text-brand-cream uppercase">
              2. How Many Reviews Should Display on the Page?
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {COUNT_PRESETS.map((count) => (
                <button
                  key={count}
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveSettings(displayMode, count)}
                  className={cn(
                    'cursor-pointer border px-4 py-2 font-heading text-xs tracking-[0.15em] uppercase transition-colors',
                    maxDisplayCount === count
                      ? 'border-brand-gold bg-brand-gold text-brand-black font-bold'
                      : 'hairline-border bg-brand-black text-brand-cream hover:border-brand-gold',
                  )}
                >
                  {count === 24 ? 'Up to 24' : `Show ${count} Reviews`}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Filter & Search */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b hairline-border pb-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', `All (${reviews.length})`],
                ['featured', `Chosen / Pinned (${featuredCount})`],
                ['visible', `Visible (${visibleCount})`],
                ['hidden', `Hidden (${hiddenCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterTab(key)}
                className={cn(
                  'cursor-pointer border px-3.5 py-2 font-heading text-xs tracking-[0.15em] uppercase',
                  filterTab === key
                    ? 'border-brand-gold bg-brand-gold text-brand-black'
                    : 'hairline-border bg-brand-charcoal text-brand-muted hover:text-brand-white',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-72">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search reviewer or text..."
            />
          </div>
        </div>

        {/* Reviews List */}
        {loading ? (
          <div className="border hairline-border bg-brand-charcoal/50 p-6 text-xs text-brand-muted">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin text-brand-gold" />
            Loading member reviews...
          </div>
        ) : filteredReviews.length === 0 ? (
          <EmptyState
            icon={<Star className="h-4 w-4" />}
            eyebrow="Member Reviews"
            title="No Reviews Match This Filter"
            description="When members submit reviews, you can choose/pin your favorites or hide unwanted ones right here."
            compact
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filteredReviews.map((rev) => {
              const isBusy = busyId === rev.id;
              return (
                <article
                  key={rev.id}
                  className={cn(
                    'flex flex-col justify-between border p-5 transition-colors',
                    !rev.is_visible
                      ? 'border-rose-500/35 bg-brand-charcoal/35 opacity-75'
                      : rev.is_featured
                        ? 'border-brand-gold bg-brand-charcoal/85 shadow-lg'
                        : 'hairline-border bg-brand-charcoal/65',
                  )}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            className={cn(
                              'h-4 w-4',
                              s <= rev.rating
                                ? 'fill-brand-gold text-brand-gold'
                                : 'text-brand-muted/35',
                            )}
                          />
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {rev.is_featured && (
                          <span className="inline-flex items-center gap-1 border border-brand-gold bg-brand-gold px-2 py-0.5 font-heading text-[10px] font-bold tracking-[0.14em] text-brand-black uppercase">
                            <Sparkles className="h-2.5 w-2.5" />
                            Chosen
                          </span>
                        )}
                        {!rev.is_visible && (
                          <span className="border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 font-heading text-[10px] tracking-[0.14em] text-rose-300 uppercase">
                            Hidden
                          </span>
                        )}
                        {rev.vip_tier && (
                          <span className="inline-flex items-center gap-1 border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 font-heading text-[10px] tracking-[0.14em] text-brand-gold uppercase">
                            <Crown className="h-2.5 w-2.5" />
                            {rev.vip_tier}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="mt-3 font-body text-sm leading-relaxed text-brand-cream">
                      &ldquo;{rev.comment}&rdquo;
                    </p>

                    <p className="mt-3 text-xs text-brand-muted">
                      <span className="font-medium text-brand-white">{rev.full_name}</span>{' '}
                      <span className="text-brand-gold">@{rev.username}</span> &bull;{' '}
                      {new Date(rev.updated_at).toLocaleDateString()}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t hairline-border pt-3.5">
                    <Button
                      variant={rev.is_featured ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleToggleFeatured(rev)}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {rev.is_featured ? 'Chosen (Unpin)' : 'Choose / Pin'}
                    </Button>

                    <Button
                      variant="subtle"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleToggleVisible(rev)}
                    >
                      {rev.is_visible ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Hide from Site
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5 text-emerald-400" />
                          Show on Site
                        </>
                      )}
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      onClick={() => void handleDelete(rev)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                      Delete
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </PageContainer>
    </div>
  );
}
