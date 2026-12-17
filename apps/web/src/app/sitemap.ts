import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ['', '/arena', '/arena/live', '/arena/create', '/tournaments', '/tournaments/create', '/spectate', '/discover', '/rankings', '/squads', '/champions', '/rewards', '/exchange', '/intelligence', '/evidence', '/community', '/help'];
  return routes.map((path) => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
    changeFrequency: path === '' ? 'hourly' : 'daily',
    priority: path === '' ? 1 : path.startsWith('/arena') || path.startsWith('/tournaments') ? 0.8 : 0.6,
  }));
}
