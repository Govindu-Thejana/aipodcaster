// Convex HTTP actions (convex/http.ts) are served from the deployment's
// ".convex.site" domain, which mirrors the ".convex.cloud" client URL.
// Set NEXT_PUBLIC_CONVEX_SITE_URL to override (e.g. for a custom domain).
const convexSiteUrl =
  process.env.NEXT_PUBLIC_CONVEX_SITE_URL ??
  process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\.convex\.cloud\/?$/, ".convex.site");

// Returns the URL that downloads a podcast's audio as an .mp3 file,
// or null if the Convex URL is not configured.
export const getPodcastDownloadUrl = (podcastId: string): string | null => {
  if (!convexSiteUrl) return null;

  return `${convexSiteUrl}/download?podcastId=${encodeURIComponent(podcastId)}`;
};
