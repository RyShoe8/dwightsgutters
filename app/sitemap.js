import { siteData } from '../lib/siteData.mjs';
import { sitemapEntries } from '../lib/seo.mjs';
// Read the current published URLs on each sitemap request.
export const dynamic = 'force-dynamic';
export default async function sitemap() {
  return sitemapEntries(await siteData());
}
