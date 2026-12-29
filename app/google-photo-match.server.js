// Asks Google where else a photo of the same thing appears online. Google Lens
// itself has no way in for other apps; this is Cloud Vision's web detection.
// GOOGLE_VISION_KEY is set on the server, and without it this is skipped.
import db from './db.server.js';
import { monthKey, photoChecksUsed, takeOne } from './photo-usage.server.js';

// Google gives 1,000 photos a month free. Stopping short of that keeps it free.
export const GOOGLE_LIMIT = 900;
const GOOGLE = '*google';

export const googleOn = () => Boolean(process.env.GOOGLE_VISION_KEY);

export async function googleUsage(options = {}) {
  return googleOn() ? { used: await photoChecksUsed(GOOGLE, options), limit: GOOGLE_LIMIT } : null;
}

const line = (value) => String(value || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
const lines = (values, max) => [...new Set((values || []).map(line).filter(Boolean))].slice(0, max);

// The title and whose site it's on, so the search knows where to look.
function page({ pageTitle, url }) {
  const title = line(pageTitle).slice(0, 100);
  const site = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
  return title && site ? `${title} (${site})` : title;
}

// What Google thinks it is, or null. It only ever helps: any trouble here and
// the check carries on without it. Only the first photo is sent.
export async function googleMatch(photo, { client = db, get = fetch, month = monthKey() } = {}) {
  if (!googleOn()) return null;
  try {
    if (!(await takeOne(client, GOOGLE, month, GOOGLE_LIMIT))) return null;
    const response = await get('https://vision.googleapis.com/v1/images:annotate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GOOGLE_VISION_KEY },
      body: JSON.stringify({ requests: [{ image: { content: photo.data }, features: [{ type: 'WEB_DETECTION', maxResults: 10 }] }] }),
      signal: AbortSignal.timeout(8000),
    });
    const body = await response.json();
    const problem = body.error || body.responses?.[0]?.error;
    if (!response.ok || problem) throw new Error(problem?.message || `status ${response.status}`);
    const web = body.responses?.[0]?.webDetection || {};
    const match = {
      guesses: lines(web.bestGuessLabels?.map((entry) => entry.label), 3),
      names: lines(web.webEntities?.map((entry) => entry.description), 6),
      pages: lines(web.pagesWithMatchingImages?.map(page), 8),
    };
    return match.guesses.length || match.names.length || match.pages.length ? match : null;
  } catch (error) {
    console.error('Google photo match failed', error?.message);
    return null;
  }
}
