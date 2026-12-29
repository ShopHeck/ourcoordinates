import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseShopifyJson } from '../../scripts/shopify-json.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const template = parseShopifyJson(read('templates/page.valentines-magnetic.json'));
const buy = read('sections/vday-buy.liquid');

test('every section and block in the template exists and is ordered', () => {
  assert.deepEqual([...template.order].sort(), Object.keys(template.sections).sort());
  for (const section of Object.values(template.sections)) {
    const file = `sections/${section.type}.liquid`;
    assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), file);
    const schema = JSON.parse(read(file).match(/{% schema %}([\s\S]*?){% endschema %}/)[1]);
    const ids = schema.settings.map((s) => s.id);
    for (const id of Object.keys(section.settings)) assert.ok(ids.includes(id), `${file}: ${id}`);
    for (const block of Object.values(section.blocks ?? {})) {
      const def = schema.blocks.find((b) => b.type === block.type);
      for (const id of Object.keys(block.settings)) {
        assert.ok(def.settings.some((s) => s.id === id), `${file}: ${block.type}.${id}`);
      }
    }
  }
});

test('buy box posts one variant id and a quantity through the theme cart handler', () => {
  assert.match(buy, /form 'product', p, data-product-form: ''/);
  assert.match(buy, /type="radio" name="id" value="{{ variant\.id }}"/);
  assert.match(buy, /name="quantity"/);
  assert.match(buy, /type="submit" class="btn" data-atc/);
});

test('buy box and date section agree on the order-by dates', () => {
  const s = template.sections.buy.settings;
  const deadlines = Object.values(template.sections.dates.blocks)
    .filter((b) => b.settings.is_deadline).map((b) => b.settings.date);
  assert.deepEqual(deadlines, [s.standard_by, s.priority_by]);
});

test('announcement bar does not promise the engraving lead time on this page', () => {
  assert.match(read('sections/announcement-bar.liquid'), /template == 'page\.valentines-magnetic'/);
});

test('buy box sells only the style the page describes, by color name', () => {
  assert.match(buy, /style_found and variant\.option1 != style -%}{%- continue/);
  assert.doesNotMatch(buy, /{{ variant\.title/, 'show the color, not "Style / Color"');
  assert.match(read('templates/page.valentines-magnetic.json'), /"style": "Matching Set"/);
});
