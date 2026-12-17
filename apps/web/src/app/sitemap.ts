import type { MetadataRoute } from 'next';

const BASE = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ['', '/arena', '/arena/live', '/arena/create', '/tournaments', '/tournaments/create', '/spectate', '/discover', '/rankings', '/squads', '/champions', '/rewards', '/exchange', '/intelligence', '/evidence', '/community', '/help'];
  return routes.map((path) => ({
    url: `${BASE}${path}`,
    lastModified: new Date(),
    changeFrequency: path === '' ? 'hourly' : 'daily',
    priority: path === '' ? 1 : path.startsWith('/arena') || path.startsWith('/tournaments') ? 0.8 : 0.6,
  }));
}
