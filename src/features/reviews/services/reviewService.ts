import { supabase } from '@/lib/supabase/client';
import type {
  AdminReviewRow,
  PublicReviewRow,
  SiteReviewDisplayMode,
  SiteReviewRecord,
  SiteReviewSettingsRecord,
} from '@/lib/supabase/database.types';

export async function fetchPublicReviews(limit = 24): Promise<{
  reviews: PublicReviewRow[];
  error: string | null;
}> {
  if (!supabase) return { reviews: [], error: null };
  const { data, error } = await supabase.rpc('get_public_reviews', { p_limit: limit });
  if (error) return { reviews: [], error: error.message };
  return {
    reviews: (Array.isArray(data) ? data : []).map((r) => ({
      ...r,
      overall_avg_rating:
        r.overall_avg_rating !== undefined ? Number(r.overall_avg_rating) : undefined,
      total_visible_count:
        r.total_visible_count !== undefined ? Number(r.total_visible_count) : undefined,
    })),
    error: null,
  };
}

export async function submitSiteReview(
  rating: number,
  comment: string,
): Promise<{ review: SiteReviewRecord | null; error: string | null }> {
  if (!supabase) return { review: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('submit_site_review', {
    p_rating: rating,
    p_comment: comment.trim(),
  });
  if (error) return { review: null, error: error.message };
  return { review: data, error: null };
}

export async function fetchAdminReviews(): Promise<{
  reviews: AdminReviewRow[];
  error: string | null;
}> {
  if (!supabase) return { reviews: [], error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_get_all_reviews');
  if (error) return { reviews: [], error: error.message };
  return { reviews: Array.isArray(data) ? data : [], error: null };
}

export async function fetchReviewSettings(): Promise<{
  settings: SiteReviewSettingsRecord;
  error: string | null;
}> {
  const fallback: SiteReviewSettingsRecord = {
    id: 1,
    display_mode: 'all_visible',
    max_display_count: 6,
    updated_by: null,
    updated_at: new Date().toISOString(),
  };
  if (!supabase) return { settings: fallback, error: null };

  const { data, error } = await supabase
    .from('site_review_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    return { settings: fallback, error: error?.message ?? null };
  }
  return {
    settings: {
      ...data,
      max_display_count: Number(data.max_display_count ?? 6),
    },
    error: null,
  };
}

export async function updateReviewSettings(
  displayMode: SiteReviewDisplayMode,
  maxDisplayCount: number,
): Promise<{ settings: SiteReviewSettingsRecord | null; error: string | null }> {
  if (!supabase) return { settings: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_update_review_settings', {
    p_display_mode: displayMode,
    p_max_display_count: maxDisplayCount,
  });
  if (error) return { settings: null, error: error.message };
  return { settings: data, error: null };
}

export async function moderateSiteReview(params: {
  reviewId: string;
  isVisible?: boolean | null;
  isFeatured?: boolean | null;
}): Promise<{ review: SiteReviewRecord | null; error: string | null }> {
  if (!supabase) return { review: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_moderate_review', {
    p_review_id: params.reviewId,
    p_is_visible: typeof params.isVisible === 'boolean' ? params.isVisible : null,
    p_is_featured: typeof params.isFeatured === 'boolean' ? params.isFeatured : null,
  });
  if (error) return { review: null, error: error.message };
  return { review: data, error: null };
}

export async function deleteSiteReview(
  reviewId: string,
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_delete_review', {
    p_review_id: reviewId,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: Boolean(data), error: null };
}
