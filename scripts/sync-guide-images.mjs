import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const publish = args.includes('--publish');
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
};

const mapPath = resolve(valueAfter('--map') || resolve(ROOT, 'scripts/guide-image-map.json'));
const blogHandle = valueAfter('--blog') || 'travel-tips';
const store = (process.env.SHOPIFY_STORE || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const clientId = process.env.SHOPIFY_CLIENT_ID;
const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
let token = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
const version = process.env.SHOPIFY_API_VERSION || '2026-07';

if (!store || (!token && !(clientId && clientSecret))) {
  throw new Error(
    'Set SHOPIFY_STORE and either SHOPIFY_ADMIN_ACCESS_TOKEN (shpat_...) or SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET.'
  );
}
if (token && token.startsWith('shptka_')) {
  throw new Error('Theme Access tokens (shptka_...) cannot call the Admin GraphQL API.');
}

if (!token && clientId && clientSecret) {
  const tokenRes = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret
    })
  });
  const rawBody = await tokenRes.text();
  let tokenPayload;
  try {
    tokenPayload = JSON.parse(rawBody);
  } catch {
    throw new Error(`Shopify OAuth returned HTTP ${tokenRes.status} (non-JSON).`);
  }
  if (!tokenRes.ok || !tokenPayload.access_token) {
    throw new Error(`Failed to exchange Shopify client credentials (HTTP ${tokenRes.status}): ${JSON.stringify(tokenPayload)}`);
  }
  token = tokenPayload.access_token;
}

async function graphql(query, variables = {}) {
  const response = await fetch(`https://${store}/admin/api/${version}/graphql.json`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'x-shopify-access-token': token
    },
    body: JSON.stringify({ query, variables })
  });
  const payload = await response.json();
  if (!response.ok || payload.errors) {
    throw new Error(`Shopify Admin request failed: ${JSON.stringify(payload.errors || { status: response.status })}`);
  }
  return payload.data;
}

const PRODUCTS_QUERY = `
  query ProductImages($cursor: String) {
    products(first: 100, after: $cursor) {
      nodes {
        handle
        title
        media(first: 3) {
          nodes {
            ... on MediaImage {
              image { url altText width height }
            }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

const BLOGS_QUERY = `
  query BlogArticlesForImages {
    blogs(first: 50) {
      nodes {
        id
        handle
        articles(first: 250) {
          nodes {
            id
            handle
            title
            body
            isPublished
            image { url altText }
          }
          pageInfo { hasNextPage }
        }
      }
      pageInfo { hasNextPage }
    }
  }
`;

const UPDATE_ARTICLE_MUTATION = `
  mutation UpdateGuideWithImages($id: ID!, $article: ArticleUpdateInput!) {
    articleUpdate(id: $id, article: $article) {
      article { id handle isPublished image { url altText } }
      userErrors { code field message }
    }
  }
`;

async function fetchProductImages() {
  const map = new Map();
  // Tier 1: Shopify Admin GraphQL (requires read_products scope; no storefront rate limits)
  try {
    let cursor = null;
    while (true) {
      const data = await graphql(PRODUCTS_QUERY, { cursor });
      for (const product of data.products.nodes) {
        const img = product.media.nodes.map((n) => n?.image).find((i) => i?.url);
        if (img) {
          map.set(product.handle, {
            title: product.title,
            url: img.url,
            altText: img.altText || product.title,
            width: img.width || 1000,
            height: img.height || 1000
          });
        }
      }
      if (!data.products.pageInfo.hasNextPage) break;
      cursor = data.products.pageInfo.endCursor;
    }
    if (map.size > 0) return map;
  } catch (adminErr) {
    console.warn(`Admin products query unavailable (${adminErr.message}); falling back to storefront products.json...`);
  }

  // Tier 2: Public storefront /products.json (needs no read_products scope)
  for (const origin of [`https://${store}`, 'https://ourcoordinates.com']) {
    try {
      const res = await fetch(`${origin}/products.json?limit=250`, {
        headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' }
      });
      if (!res.ok) continue;
      const data = await res.json();
      for (const product of data.products || []) {
        const img = (product.images || [])[0];
        if (img?.src) {
          map.set(product.handle, {
            title: product.title,
            url: img.src,
            altText: img.alt || product.title,
            width: img.width || 1000,
            height: img.height || 1000
          });
        }
      }
      if (map.size > 0) return map;
    } catch (_) {}
  }

  throw new Error(
    'Could not load product images. Add the `read_products` scope to your Shopify Dev Dashboard app (alongside `read_content` and `write_content`) and re-run.'
  );
}

const escapeAttr = (str = '') => String(str)
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

function stripPreviousInlineFigures(body) {
  return body.replace(/\n?<!-- oc-guide-img:\d+:start -->[\s\S]*?<!-- oc-guide-img:\d+:end -->\n?/g, '\n');
}

function renderFigure(index, item, image) {
  const alt = escapeAttr(item.alt || image.altText || image.title);
  const href = escapeAttr(item.href || `/products/${item.product}`);
  const src = escapeAttr(image.url);
  const w = image.width || 1000;
  const h = image.height || 1000;
  return [
    `<!-- oc-guide-img:${index}:start -->`,
    `<figure class="article-inline-figure">`,
    `<a href="${href}"><img src="${src}" alt="${alt}" loading="lazy" width="${w}" height="${h}"></a>`,
    `<figcaption><a href="${href}">${escapeAttr(item.caption)}</a></figcaption>`,
    `</figure>`,
    `<!-- oc-guide-img:${index}:end -->`
  ].join('');
}

function injectInlineFigures(rawBody, inlineSpecs, productImages) {
  const cleanBody = stripPreviousInlineFigures(rawBody);
  const h2Matches = [...cleanBody.matchAll(/<h2\b[^>]*>[\s\S]*?<\/h2>/gi)];
  const insertions = [];

  inlineSpecs.forEach((spec, idx) => {
    const img = productImages.get(spec.product);
    if (!img) return;
    // Insert right BEFORE the (afterH2Index + 1)th H2 so the image sits cleanly at the end of that section
    const targetH2 = h2Matches[Math.min(spec.afterH2Index + 1, h2Matches.length - 1)];
    if (!targetH2) return;
    insertions.push({
      pos: targetH2.index,
      html: `\n${renderFigure(idx + 1, spec, img)}\n`
    });
  });

  // Apply from back to front so string indices remain valid
  insertions.sort((a, b) => b.pos - a.pos);
  let nextBody = cleanBody;
  for (const ins of insertions) {
    nextBody = `${nextBody.slice(0, ins.pos)}${ins.html}${nextBody.slice(ins.pos)}`;
  }
  return { body: nextBody, injectedCount: insertions.length };
}

const imageMap = JSON.parse(await readFile(mapPath, 'utf8')).guides;
const [productImages, blogData] = await Promise.all([fetchProductImages(), graphql(BLOGS_QUERY)]);
const targetBlog = blogData.blogs.nodes.find((b) => b.handle === blogHandle);
if (!targetBlog) throw new Error(`Blog "${blogHandle}" not found on ${store}.`);

const articlesByHandle = new Map(targetBlog.articles.nodes.map((a) => [a.handle, a]));
const plan = [];
const missingArticles = [];
const missingProducts = new Set();

for (const [handle, spec] of Object.entries(imageMap)) {
  const article = articlesByHandle.get(handle);
  if (!article) {
    missingArticles.push(handle);
    continue;
  }
  const heroImg = productImages.get(spec.heroProduct);
  if (!heroImg) missingProducts.add(spec.heroProduct);
  for (const item of spec.inline) {
    if (!productImages.has(item.product)) missingProducts.add(item.product);
  }
  const { body: nextBody, injectedCount } = injectInlineFigures(article.body || '', spec.inline, productImages);
  plan.push({
    article,
    heroImage: heroImg ? { url: heroImg.url, altText: spec.heroAlt || heroImg.altText } : null,
    nextBody,
    injectedCount
  });
}

console.log(JSON.stringify({
  store,
  blogHandle,
  apply,
  publish,
  matchedArticles: plan.length,
  missingArticles,
  missingProducts: [...missingProducts],
  preview: plan.map((p) => ({
    handle: p.article.handle,
    hadHero: Boolean(p.article.image?.url),
    heroUrl: p.heroImage?.url || null,
    inlineImages: p.injectedCount
  }))
}, null, 2));

if (!apply) {
  console.log('Dry run only. Re-run with --apply (and optionally --publish) to attach featured and inline images.');
  process.exit(0);
}

const backupDir = resolve(ROOT, '.blog-admin-backups');
await mkdir(backupDir, { recursive: true });
const backupPath = resolve(backupDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-pre-image-sync.json`);
await writeFile(backupPath, `${JSON.stringify({ store, articles: plan.map((p) => p.article) }, null, 2)}\n`);

for (const item of plan) {
  const input = {
    body: item.nextBody
  };
  if (item.heroImage) {
    input.image = item.heroImage;
  }
  if (publish) {
    input.isPublished = true;
  }
  const result = await graphql(UPDATE_ARTICLE_MUTATION, { id: item.article.id, article: input });
  if (result.articleUpdate.userErrors.length) {
    throw new Error(`Shopify rejected ${item.article.handle}: ${JSON.stringify(result.articleUpdate.userErrors)}`);
  }
  console.log(`Updated ${item.article.handle}: hero=${Boolean(result.articleUpdate.article.image?.url)}, inline=${item.injectedCount}`);
}

console.log(`Done! Updated ${plan.length} guides with featured + inline product photography. Backup: ${backupPath}`);
