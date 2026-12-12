import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { extractFaqPairs, validateNewArticle } from '../../scripts/blog-admin-contracts.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

test('article template renders FAQPage schema, https BlogPosting image, TOC, and live product strip', () => {
  const article = read('sections/main-article.liquid');
  const faqSnippet = read('snippets/article-faq-schema.liquid');
  const css = read('assets/article.css');

  assert.match(article, /render 'article-faq-schema'/);
  assert.match(article, /article_image_url/);
  assert.match(article, /prepend: 'https:'/);
  assert.match(article, /"@id": "\{\{ shop\.url \}\}\/#organization"/);
  assert.match(article, /article-page__content--duplicate-h2/);
  assert.match(article, /data-article-toc/);
  assert.match(article, /all_products\[fp_clean\]/);
  assert.match(article, /render 'product-card', card_product: fp/);

  assert.match(faqSnippet, /"@type":"FAQPage"/);
  assert.match(faqSnippet, /article\.metafields\.custom\.faq_json/);
  assert.match(faqSnippet, /\?<\/h3>/);
  assert.match(faqSnippet, /\?<\/strong>/);

  assert.match(css, /\.article-page__content--duplicate-h2 > h2:first-child/);
  assert.match(css, /\.article-toc\s*\{/);
  assert.match(css, /\.article-products__grid\s*\{/);
});

test('blog index exposes curated topic filters and numbered pagination', () => {
  const blog = read('sections/main-blog.liquid');
  assert.match(blog, /class="blog-filters"/);
  assert.match(blog, /Engraving Ideas/);
  assert.match(blog, /\/tagged\//);
  assert.match(blog, /for part in paginate\.parts/);
});

test('global.js prefills PDP engraving inputs from the ?engrave= query parameter', () => {
  const js = read('assets/global.js');
  assert.match(js, /URLSearchParams\(window\.location\.search\)\.get\('engrave'\)/);
  assert.match(js, /\[data-engrave-input\], \[data-engrave-input-side="1"\]/);
});

test('llms.txt and llms-full.txt exclude noise, fix shipping/social claims, and expose engraving guides', () => {
  for (const path of ['templates/llms.txt.liquid', 'templates/llms-full.txt.liquid']) {
    const content = read(path);
    assert.doesNotMatch(content, /package-protection-shop/);
    assert.doesNotMatch(content, /gdpr-compliance|appi-compliance|ccpa-compliance|ccpa-opt-out/);
    assert.doesNotMatch(content, /7-20 business days/);
    assert.doesNotMatch(content, /facebook\.com\/ourcoordinate\b/);
    assert.match(content, /facebook\.com\/ourcoordinates/);
    assert.match(content, /what-to-engrave-on-a-necklace-50-meaningful-ideas/);
    assert.match(content, /a\.tags contains 'Engraving Ideas'/);
  }
});

test('seasonal fallback copy does not leave a stale Dec 7 deadline behind', () => {
  const headerGroup = read('sections/header-group.json');
  const index = read('templates/index.json');
  assert.doesNotMatch(headerGroup, /Order by Dec 7/);
  assert.doesNotMatch(index, /Order by Dec 7/);
});

test('validateNewArticle and extractFaqPairs enforce high-intent guide standards', () => {
  const goodBody = `
    <p>${'A thoughtful guide to choosing an engraving that holds real meaning for everyday wear. '.repeat(85)}</p>
    <h2>Coordinates of a Meaningful Place</h2>
    <p>Preview your message on the <a href="/products/coordinates-bracelet?engrave=Always.">Coordinates Cuff Bracelet</a> or browse <a href="/collections/coordinates-bracelets">coordinates bracelets</a> and the <a href="/products/engraved-cuff-bracelet">Engraved Cuff Bracelet</a>.</p>
    <h2>Names and Initials</h2><p>Keep it short and readable.</p>
    <h2>Dates and Roman Numerals</h2><p>Mark the day clearly.</p>
    <h2>Character Limits and Layout</h2><p>Match your text length to the bar or band.</p>
    <h2>Frequently Asked Questions</h2>
    <h3>How many characters fit on a bracelet?</h3><p>Up to 30 characters fit cleanly on a standard cuff or bar bracelet.</p>
    <h3>Can I engrave GPS coordinates?</h3><p>Yes, use the map pin-drop tool on the product page to generate exact coordinates.</p>
    <h3>How long does engraving take to ship?</h3><p>Engraved pieces ship in 7 to 10 business days, plus carrier transit time.</p>
    <h3>What if there is an engraving error?</h3><p>Contact us within 30 days of delivery and we will remake the piece free.</p>
    <h2>Related Guides</h2>
    <ul>
      <li><a href="/blogs/travel-tips/what-to-engrave-on-a-necklace-50-meaningful-ideas">What to engrave on a necklace</a></li>
      <li><a href="/blogs/travel-tips/how-to-order">How to order coordinates jewelry</a></li>
    </ul>
  `;

  assert.equal(extractFaqPairs(goodBody).length, 4);
  const ok = validateNewArticle({
    handle: 'what-to-engrave-on-a-bracelet-50-meaningful-ideas',
    title: 'What to Engrave on a Bracelet: 50 Meaningful Ideas',
    seoTitle: 'What to Engrave on a Bracelet: 50 Meaningful Ideas',
    summary: 'Not sure what to engrave on a bracelet? Explore 50 meaningful ideas from GPS coordinates and dates to short phrases, names, and layout tips.',
    tags: ['Engraving Ideas', 'Coordinates'],
    body: goodBody
  });
  assert.deepEqual(ok.errors, []);

  const bad = validateNewArticle({
    handle: 'bracelet-ideas-2026',
    title: 'Short',
    seoTitle: 'Short',
    summary: 'Too short',
    tags: [],
    body: '<h1>Nope</h1><script>alert(1)</script><p>Guaranteed photo proof before your order ships.</p>'
  });
  assert.ok(bad.errors.some((e) => e.includes('evergreen without a year')));
  assert.ok(bad.errors.some((e) => e.includes('inline <script>')));
  assert.ok(bad.errors.some((e) => e.includes('photo-proof guarantee')));
});
