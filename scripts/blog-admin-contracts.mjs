import { createHash } from 'node:crypto';

const stripHtml = (value = '') => value
  .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/\s+/g, ' ')
  .trim();

export function articleFingerprint(article) {
  return createHash('sha256').update(JSON.stringify({
    title: article.title,
    // Shopify inserts insignificant line breaks between nested HTML tags on save.
    // Collapse only inter-tag whitespace so text content remains byte-sensitive.
    body: (article.body || '').replace(/>\s+</g, '><').trim(),
    summary: article.summary,
    tags: article.tags
  })).digest('hex');
}

export function buildArticleInput(update) {
  const allowed = ['title', 'body', 'summary', 'tags'];
  return Object.fromEntries(allowed
    .filter((field) => Object.hasOwn(update, field))
    .map((field) => [field, update[field]]));
}

export function validateArticleUpdate(update) {
  const errors = [];
  const title = stripHtml(update.title || '');
  const summary = stripHtml(update.summary || '');
  const body = update.body || '';
  const bodyText = stripHtml(body);
  const wordCount = bodyText ? bodyText.split(/\s+/).length : 0;
  const h2Count = (body.match(/<h2\b/gi) || []).length;
  const commercialLinks = new Set([
    ...body.matchAll(/href=["'][^"']*\/(?:products|collections)\/[^"'#?]+/gi)
  ]).size;
  const relatedLinks = new Set([
    ...body.matchAll(/href=["'][^"']*\/blogs\/[^"'#?]+/gi)
  ]).size;

  if (!update.handle) errors.push('missing handle');
  if (!update.expectedUpdatedAt) errors.push('missing expectedUpdatedAt');
  if (title.length < 30 || title.length > 65) errors.push(`title length ${title.length} is outside 30-65`);
  if (summary.length < 110 || summary.length > 165) errors.push(`summary length ${summary.length} is outside 110-165`);
  if (wordCount < 700) errors.push(`body has only ${wordCount} words`);
  if (h2Count < 2) errors.push(`body has only ${h2Count} H2 elements`);
  if (commercialLinks < 1) errors.push('body has no product or collection link');
  if (relatedLinks < 1) errors.push('body has no related article link');
  if (/<h1\b/i.test(body)) errors.push('body contains an H1');
  if (/guaranteed photo proof|guarantee(?:d)?[^.]{0,40}photo proof|photo proof[^.]{0,50}before (?:your )?(?:order|gift|piece) ships?/i.test(bodyText)) {
    errors.push('body contains a photo-proof guarantee');
  }

  return { errors, metrics: { titleLength: title.length, summaryLength: summary.length, wordCount, h2Count, commercialLinks, relatedLinks } };
}

export function extractFaqPairs(body = '') {
  const pairs = [];
  const h3Regex = /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h[23]\b|$)/gi;
  for (const match of body.matchAll(h3Regex)) {
    const q = stripHtml(match[1]);
    const a = stripHtml(match[2]);
    if (q.endsWith('?') && a.length >= 20) {
      pairs.push({ q, a });
    }
  }
  return pairs;
}

export function validateNewArticle(article) {
  const errors = [];
  const handle = String(article.handle || '').trim();
  const title = stripHtml(article.title || '');
  const seoTitle = stripHtml(article.seoTitle || article.title || '');
  const summary = stripHtml(article.summary || '');
  const body = String(article.body || '');
  const bodyText = stripHtml(body);
  const wordCount = bodyText ? bodyText.split(/\s+/).length : 0;
  const h2Matches = [...body.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  const h2Count = h2Matches.length;
  const commercialLinks = new Set([
    ...body.matchAll(/href=["'][^"']*\/(?:products|collections)\/[^"'#?]+/gi)
  ].map((m) => m[0])).size;
  const relatedLinks = new Set([
    ...body.matchAll(/href=["'][^"']*\/blogs\/[^"'#?]+/gi)
  ].map((m) => m[0])).size;
  const faqs = extractFaqPairs(body);
  const tags = Array.isArray(article.tags) ? article.tags : [];

  if (!handle || !/^[a-z0-9-]+$/.test(handle)) errors.push(`invalid handle "${handle}"`);
  if (/\b202\d\b/.test(handle)) errors.push(`handle "${handle}" should be evergreen without a year`);
  if (title.length < 25 || title.length > 78) errors.push(`title length ${title.length} outside 25-78`);
  if (seoTitle.length < 30 || seoTitle.length > 65) errors.push(`seoTitle length ${seoTitle.length} outside 30-65`);
  if (summary.length < 115 || summary.length > 160) errors.push(`summary length ${summary.length} outside 115-160`);
  if (wordCount < 1050) errors.push(`body has only ${wordCount} words (min 1050)`);
  if (h2Count < 5) errors.push(`body has only ${h2Count} H2 headings (min 5)`);
  if (h2Matches.length && stripHtml(h2Matches[0][1]).toLowerCase() === title.toLowerCase()) {
    errors.push('opening H2 duplicates article title');
  }
  if (commercialLinks < 3) errors.push(`body has only ${commercialLinks} product/collection links (min 3)`);
  if (relatedLinks < 2) errors.push(`body has only ${relatedLinks} related blog links (min 2)`);
  if (faqs.length < 4) errors.push(`body has only ${faqs.length} FAQ Q&A pairs (min 4)`);
  if (/<h1\b/i.test(body)) errors.push('body contains an H1');
  if (/<script\b/i.test(body)) errors.push('body contains an inline <script> tag (FAQ schema is rendered by theme Liquid)');
  if (/guaranteed photo proof|guarantee(?:d)?[^.]{0,40}photo proof|photo proof[^.]{0,50}before (?:your )?(?:order|gift|piece) ships?/i.test(bodyText)) {
    errors.push('body contains a photo-proof guarantee');
  }
  if (!tags.some((t) => t === 'Engraving Ideas' || t === 'Gift Guide')) {
    errors.push('tags must include "Engraving Ideas" or "Gift Guide"');
  }

  return {
    errors,
    metrics: {
      handle,
      titleLength: title.length,
      seoTitleLength: seoTitle.length,
      summaryLength: summary.length,
      wordCount,
      h2Count,
      commercialLinks,
      relatedLinks,
      faqCount: faqs.length
    }
  };
}
