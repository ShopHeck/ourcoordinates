import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const productSection = read('sections/main-product.liquid');
const announcementBar = read('sections/announcement-bar.liquid');

test('magnetic bracelet set advertises its in-stock same-day shipping cutoff', () => {
  assert.match(
    productSection,
    /product\.handle == 'magnetic-couples-bracelet-set'[\s\S]*?assign same_day_shipping = true[\s\S]*?assign prod_seconds = 0/
  );
  assert.match(
    productSection,
    /In stock &mdash; order by 12 PM ET for same-day shipping,/
  );
  assert.match(
    productSection,
    /In stock and ships the same day when ordered by 12 PM ET\./
  );
  assert.match(
    announcementBar,
    /product\.handle == 'magnetic-couples-bracelet-set'[\s\S]*?Order by 12 PM ET for same-day shipping/
  );
});

test('other products retain the global production lead time', () => {
  assert.match(productSection, /assign prod_seconds = settings\.production_days \| times: 86400/);
  assert.match(productSection, /Ships in 7–10 business days/);
  assert.match(productSection, /render 'delivery-details', same_day_shipping: fast_ship/);
  assert.match(announcementBar, /Ships in 7–10 business days/);
});

test('in-stock products tagged ships-fast skip the engraving lead time', () => {
  assert.match(productSection, /product\.tags contains 'ships-fast' or same_day_shipping[\s\S]*?assign fast_ship = true/);
  assert.match(productSection, /elsif fast_ship -%}\s*&nbsp;In stock &mdash; ships in 1–2 business days/);
  assert.match(productSection, /is_bubble_necklace == false and fast_ship == false -%}/);
});

test('holiday phase switches from engraved cutoff to in-stock to gift card', () => {
  const snippet = read('snippets/holiday-phase.liquid');
  assert.match(snippet, /assign hp_phase = 'engraved'[\s\S]*assign hp_phase = 'fast'[\s\S]*assign hp_phase = 'giftcard'/);
  assert.match(announcementBar, /render 'holiday-phase', context: 'bar'/);
  assert.match(productSection, /render 'holiday-phase', context: 'pdp', fast_product: fast_ship/);
});

test('occasion messaging links and dates come from settings and agree across the site', () => {
  const snippet = read('snippets/holiday-phase.liquid');
  assert.doesNotMatch(snippet, /\/pages\/christmas/, 'the occasion link must follow the settings');
  assert.match(snippet, /assign hp_phase = 'fast'[\s\S]*assign hp_phase = 'lastcall'[\s\S]*assign hp_phase = 'giftcard'/);
  assert.match(productSection, /assign order_by_ts = settings\.holiday_engraved_cutoff/, 'product pages must quote the same engraved cutoff as the bar');
  assert.match(productSection, /is_gift_card == false and same_day_shipping != true/);
});
