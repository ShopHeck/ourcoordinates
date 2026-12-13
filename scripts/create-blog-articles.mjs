import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateNewArticle } from './blog-admin-contracts.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const validateOnly = args.includes('--validate-only');
const apply = args.includes('--apply');
const publish = args.includes('--publish');
const valueAfter = (flag) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : null;
};

const guidesDir = resolve(valueAfter('--dir') || resolve(ROOT, 'content/engraving-guides'));
const blogHandle = valueAfter('--blog') || 'travel-tips';
const waveFilter = valueAfter('--wave');
const handlesFilter = valueAfter('--handles')
  ? new Set(valueAfter('--handles').split(',').map((h) => h.trim()).filter(Boolean))
  : null;

async function loadGuides(dir) {
  const entries = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort();
  const guides = [];
  for (const name of entries) {
    const raw = JSON.parse(await readFile(resolve(dir, name), 'utf8'));
    if (Array.isArray(raw.articles)) {
      guides.push(...raw.articles);
    } else if (raw.handle) {
      guides.push(raw);
    }
  }
  return guides;
}

const allGuides = await loadGuides(guidesDir);
const selected = allGuides.filter((guide) => {
  if (waveFilter && guide.wave !== waveFilter) return false;
  if (handlesFilter && !handlesFilter.has(guide.handle)) return false;
  return true;
});

if (!selected.length) {
  throw new Error(`No guides matched in ${guidesDir}.`);
}

const seenHandles = new Set();
const validationResults = [];
const allErrors = [];
for (const guide of selected) {
  if (seenHandles.has(guide.handle)) {
    allErrors.push(`${guide.handle}: duplicate handle in batch`);
  }
  seenHandles.add(guide.handle);
  const result = validateNewArticle(guide);
  validationResults.push(result.metrics);
  if (result.errors.length) {
    allErrors.push(`${guide.handle}: ${result.errors.join('; ')}`);
  }
}

if (allErrors.length) {
  console.error(JSON.stringify({ valid: false, errors: allErrors }, null, 2));
  process.exit(1);
}

if (validateOnly) {
  console.log(JSON.stringify({
    valid: true,
    count: validationResults.length,
    totalWords: validationResults.reduce((sum, r) => sum + r.wordCount, 0),
    totalFaqs: validationResults.reduce((sum, r) => sum + r.faqCount, 0),
    articles: validationResults
  }, null, 2));
  process.exit(0);
}

const store = (process.env.SHOPIFY_STORE || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const clientId = process.env.SHOPIFY_CLIENT_ID;
const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
let token = process.env.SHOPIFY_ADMIN_ACCESS_TOKEN;
const version = process.env.SHOPIFY_API_VERSION || '2026-07';

if (!store || (!token && !(clientId && clientSecret))) {
  throw new Error(
    'Set SHOPIFY_STORE and either SHOPIFY_ADMIN_ACCESS_TOKEN (shpat_...) or SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (or pass --validate-only for offline checks).'
  );
}

if (token && token.startsWith('shptka_')) {
  throw new Error(
    'SHOPIFY_ADMIN_ACCESS_TOKEN starts with "shptka_" (Theme Access token), which Shopify blocks from Admin GraphQL API requests. Use an Admin API token (shpat_...) or Dev Dashboard SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET with read_content/write_content scopes.'
  );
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
    const title = rawBody.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() || rawBody.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    throw new Error(`Shopify OAuth returned HTTP ${tokenRes.status} (non-JSON): ${title}. Ensure this app is installed on ${store} and supports client_credentials (Dev Dashboard custom app).`);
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

const BLOGS_QUERY = `
  query BlogAndExistingHandles {
    blogs(first: 50) {
      nodes {
        id
        handle
        title
        articles(first: 250) {
          nodes { id handle title }
          pageInfo { hasNextPage }
        }
      }
      pageInfo { hasNextPage }
    }
  }
`;

const CREATE_ARTICLE_MUTATION = `
  mutation CreateEngravingGuide($article: ArticleCreateInput!) {
    articleCreate(article: $article) {
      article { id handle title isPublished publishedAt }
      userErrors { code field message }
    }
  }
`;

const SET_SEO_METAFIELDS_MUTATION = `
  mutation SetGuideMetafields($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { ownerType namespace key value }
      userErrors { code field message }
    }
  }
`;

const blogData = await graphql(BLOGS_QUERY);
if (blogData.blogs.pageInfo.hasNextPage) {
  throw new Error('Blog pagination is incomplete; aborting.');
}
const targetBlog = blogData.blogs.nodes.find((b) => b.handle === blogHandle);
if (!targetBlog) {
  throw new Error(`Blog handle "${blogHandle}" not found on ${store}.`);
}
if (targetBlog.articles.pageInfo.hasNextPage) {
  throw new Error(`Article pagination on "${blogHandle}" is incomplete; aborting.`);
}

const existingHandles = new Set(
  blogData.blogs.nodes.flatMap((b) => b.articles.nodes.map((a) => a.handle))
);

const toCreate = selected.filter((guide) => !existingHandles.has(guide.handle));
const skipped = selected.filter((guide) => existingHandles.has(guide.handle)).map((g) => g.handle);

console.log(JSON.stringify({
  store,
  blog: { id: targetBlog.id, handle: targetBlog.handle, title: targetBlog.title },
  apply,
  publish,
  toCreate: toCreate.map((g) => ({ handle: g.handle, title: g.title, wave: g.wave || null })),
  skippedExisting: skipped
}, null, 2));

if (!apply) {
  console.log('Dry run only. Re-run with --apply (and optionally --publish) to create these articles in Shopify.');
  process.exit(0);
}

const createdLog = [];
for (const guide of toCreate) {
  const input = {
    blogId: targetBlog.id,
    handle: guide.handle,
    title: guide.title,
    author: { name: guide.author || 'OurCoordinates' },
    body: guide.body,
    summary: guide.summary,
    tags: guide.tags,
    isPublished: publish
  };
  const created = await graphql(CREATE_ARTICLE_MUTATION, { article: input });
  if (created.articleCreate.userErrors.length) {
    throw new Error(`Shopify rejected ${guide.handle}: ${JSON.stringify(created.articleCreate.userErrors)}`);
  }
  const article = created.articleCreate.article;

  const metafields = [
    { ownerId: article.id, namespace: 'global', key: 'title_tag', type: 'string', value: guide.seoTitle || guide.title },
    { ownerId: article.id, namespace: 'global', key: 'description_tag', type: 'string', value: guide.summary }
  ];
  const seoResult = await graphql(SET_SEO_METAFIELDS_MUTATION, { metafields });
  if (seoResult.metafieldsSet.userErrors.length) {
    throw new Error(`Shopify rejected SEO metafields for ${guide.handle}: ${JSON.stringify(seoResult.metafieldsSet.userErrors)}`);
  }

  createdLog.push({ id: article.id, handle: article.handle, title: article.title, isPublished: article.isPublished });
  console.log(`Created ${article.handle} (${article.isPublished ? 'published' : 'draft'}).`);
}

const logDir = resolve(ROOT, '.blog-admin-backups');
await mkdir(logDir, { recursive: true });
const logPath = resolve(logDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-created-guides.json`);
await writeFile(logPath, `${JSON.stringify({ store, blogHandle, publish, created: createdLog }, null, 2)}\n`);
console.log(`Created ${createdLog.length} guides. Receipt: ${logPath}`);
