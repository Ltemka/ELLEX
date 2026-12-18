# ELLEX

E-commerce and partner management platform.

## Modules
- Storefront and product catalog
- Customer accounts and orders
- Partner sales and commissions
- Administration and inventory

## Development
Proposed stack: React, TypeScript, Cloudflare Workers, D1 and R2.

Do not commit credentials, customer records or payment secrets.

## Marketing V2 – Admin commission configuration

The Admin screen is at `/admin/`. It uses the existing verified customer session;
no public sign-up grants administrative access. Configure the Pages environment
variable `ELLEX_ADMIN_USER_IDS` with a comma-separated list of explicitly authorized
user IDs (the ID shown in the signed-in account screen). Keep `AUTH_ENABLED=true`
and the existing login/verification prerequisites configured. Never put account IDs
or secrets in the source as an access-control mechanism.

Before enabling this feature on a deployment, apply
`db/migrations/003_commission_policies.sql` to its D1 database. This migration is
additive and does not activate any commission policy. The screen starts with sample
tiers; an authorized admin must save a version to schedule a policy from the first
day of the selected future month (Asia/Ulaanbaatar). Versions are append-only.
For a given month, the latest saved version is used from that month onward until
a later effective month takes precedence. Previous effective months are not editable.

The fixed budget caps are 10% own sales, 10% first-line referral sales, and a 10%
future Admin incentive reserve. Both schedules accept editable MNT thresholds and
rates from 0% to 10%. Range ends are derived from the next lower threshold.
Flat and marginal calculations are supported, with an optional minimum own sales
qualifier for direct referral commission.

This stage delivers policy storage, role-protected editing, version history, and
a hypothetical preview only. It does not calculate real order commissions, create
paid entitlements, grant incentives or connect a payment provider. Those jobs need
verified external retail-sale attribution, sponsor and refund data, settlement
and ledger controls before being enabled. Personal consumption cashback is separate.

Run the dependency-free tests using Node 22.13 or newer:
`node --test tests/commission-policy.test.mjs`.

## Customer cabinet

`/account/` is a responsive, verified-session-only customer page. It uses `/api/me`
and `/api/orders` to show the customer's own profile, order history, search, status
filters and actual order totals (not payment or commission totals). No new production
schema or payout calculation is needed. Referral/retail-sales data and commissions
remain explicitly unavailable until their underlying business records and settlement
logic are implemented. The Pages preview deployments can display a clearly labeled,
read-only mock dashboard via `/account/?demo=1`; the production hostname cannot enter
mock mode. All sample values are fictional, and demo mode does not contact an API.

Tests: `node --test tests/*.test.mjs`.

## ELLEX production storefront

The storefront uses an original ELLEX brand direction with category navigation,
search, product details and sort controls, shopping cart, account sign-in and
links to the customer cabinet, business overview and FAQs. The existing verified
session, Turnstile, registration, and order APIs are retained. Catalog content
uses the live D1 products table with 54 catalog entries (eight departments at the time of consolidation). Product prices and availability remain provisional; stock is zero until supply is confirmed. Existing imagery is labeled as fictional ELLEX packaging concepts. New products use an image-pending state rather than an unverified photo. Unavailable items cannot be added or ordered. No real referral tracking, compensation settlement or payments are activated.

The generated hero and four catalog thumbnails are WebP assets embedded in
`store/visuals.css` for the production storefront. All imagery is original, not Amway imagery.

## Single canonical site

All future storefront, account, and admin changes should be made on `main` and published through the existing Cloudflare Pages production project at https://ellex-502.pages.dev/. `/account/` and `/admin/` are paths on the same site, not separate websites. Historical branches are retained only as source history; do not maintain separate public storefronts. The live D1 database remains unchanged by the consolidation.


## Catalog examples and preorder
Each of the 54 catalog products includes an original illustrative image and item-specific description. Supplier specifications, stock and final price are not established by the examples. A verified user can create a preorder with explicit acknowledgement even when stock is insufficient. Such an order has an explicit `preorder` status, no payment and no inventory or commission update. Server calculates totals from D1; no stock fabrication. Build catalog photography rules are in `store/catalog-photos-a.css` and `store/catalog-photos-b.css`. 
