/** Where the live game is. Search engines and shared links use it, so a new address only changes here. */
export const SITE = "https://hearth-and-harbor.ghurikiprabhanjana.workers.dev";
/** The pages Google should list. Each one names its own address as the official one, so `?room=` links don't count as extra pages. */
export const PAGES = ["/", "/how-to-play/", "/board-preview/"];

export const robots = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;
export const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.map(page => `  <url><loc>${SITE}${page}</loc></url>`).join("\n")}\n</urlset>\n`;
/** Fills in the address where a page says %SITE%. */
export const withSite = (html: string) => html.replaceAll("%SITE%", SITE);
