# Wolf ring PDP audit — Dec 2026

Products: `mens-wolf-ring` ($32), `luxury-wolf-mens-ring` ($27). Both tagged
`no-personalization` + `ships-fast`, both on the shared `non-custom` template.

## Findings

| Sev | Issue | Status |
|---|---|---|
| **Legal** | Copy claimed "Made In The USA" / "Forged By Hand In The USA". The only review is imported from AliExpress (alicdn photos, "review collected from another provider"). An unqualified Made-in-USA claim must be true for "all or virtually all" of the product (FTC). | Removed from copy. Re-add only if verifiable. |
| High | Buy box contradicted itself: "In stock — ships in 1–2 business days" next to "Ships in 7–10 business days" and "Free remake on engraving errors" on a product with no engraving. Affected every non-engraved / `ships-fast` PDP. | Fixed in `main-product.liquid`. |
| High | Copy promised "Free USA shipping on all domestic orders, 3–4 / 3–5 day delivery" — store threshold is $50; both rings are under it. | Removed; theme shipline is the single source. |
| High | Sizes listed as 7–12 (copy + luxury meta description); only 9–12 exist. | Fixed. |
| High | Luxury: Silver option offered in every size, 0 stock, inventory policy DENY → shoppers pick it and hit "Sold out". | Theme now strikes through unreachable option values (all products). **Admin:** delete the Silver variants or restock. |
| Med | Cross-sell was necklaces under "Complete the set" — wrong audience. | New `product.mens-ring` template → `mens-rings` collection, sizing + care accordions. |
| Med | Off-brand copy ("assert dominance", "carnal nature", "Luxury") against PRODUCT.md voice; external Giphy GIF in description (3rd-party request, no dimensions). | Rewritten, GIF removed. |
| Med | Alt text was "…, 7 - OurCoordinates" on every image. | Descriptive alts on all 15 images. |
| Low | Lead images: mens led with a small dark shot; luxury led with a gold+silver photo (silver unbuyable). | Reordered to the clearest buyable shot first. |

## Flagged, not changed

- **IP risk:** the luxury ring's howling-wolf medallion closely resembles a well-known video game franchise's wolf emblem. Worth a check before advertising it.
- **Inventory:** `mens-wolf-ring` shows ~9,800 units per size and size 11 at 0 with CONTINUE — placeholder counts. Fine for dropship, but Google may read them literally.
- **Product type:** luxury ring is typed "Couples Jewelry". Change to "Ring" once you confirm no smart collection depends on it.
- **Reviews:** mens ring has 0; luxury has 1 imported review that calls it "hollow inside". Request reviews from recent buyers.
- Silver product image (#4) on the luxury ring stays until the Silver variant is resolved.

Original titles, descriptions, SEO and alt text: `original-product-data.json`.
