-- Expand the existing, original starter graphs into industry-specific catalog entries.
-- Installation continues to create an inactive draft in the customer's tenant.
WITH workflow(kind, slug) AS (
  VALUES
    (0, 'welcome-services-menu'), (1, 'business-lead-intake'),
    (2, 'faq-and-business-hours'), (3, 'appointment-self-booking'),
    (4, 'shopify-order-support'), (5, 'service-feedback-rating'),
    (6, 'catalog-and-quote-request'), (7, 'invoice-payment-assistance'),
    (8, 'opt-in-follow-up-triage')
), industry(slug, name, kinds) AS (
  VALUES
    ('restaurant', 'Restaurant / cloud kitchen', ARRAY[0,4,5,6]),
    ('residential-real-estate', 'Residential real estate', ARRAY[1,3,8]),
    ('commercial-real-estate', 'Commercial real estate', ARRAY[1,3,2]),
    ('car-dealer', 'Car dealership', ARRAY[1,3,8]),
    ('auto-workshop', 'Auto workshop', ARRAY[3,4,5,7]),
    ('clinic', 'Clinic / doctor', ARRAY[3,2,5]),
    ('dental', 'Dental clinic', ARRAY[3,2,8]),
    ('diagnostics', 'Diagnostics lab', ARRAY[3,4,2]),
    ('pharmacy', 'Pharmacy', ARRAY[4,2,6]),
    ('salon', 'Salon & spa', ARRAY[3,5,6,8]),
    ('fitness', 'Gym / fitness studio', ARRAY[1,3,7]),
    ('coaching', 'Coaching / tuition', ARRAY[1,2,7]),
    ('school', 'School admissions', ARRAY[1,3,2]),
    ('travel', 'Travel agency', ARRAY[1,6,7]),
    ('hotel', 'Hotel / resort', ARRAY[3,2,5]),
    ('events', 'Event planning', ARRAY[1,3,7]),
    ('jewellery', 'Jewellery store', ARRAY[3,6,8]),
    ('diamonds', 'Diamond retailer', ARRAY[1,2,6]),
    ('clothing', 'Clothing / boutique', ARRAY[4,6,8]),
    ('kidswear', 'Kidswear', ARRAY[4,6,8]),
    ('furniture', 'Furniture & furnishings', ARRAY[3,4,6]),
    ('interiors', 'Interior design', ARRAY[1,3,7]),
    ('electronics', 'Electronics / mobile store', ARRAY[4,2,6]),
    ('computer-store', 'Computer hardware store', ARRAY[1,4,6]),
    ('solar', 'Solar installation', ARRAY[1,3,2]),
    ('electrical', 'Electrical contractor', ARRAY[1,3,7]),
    ('fmcg', 'FMCG distribution', ARRAY[1,6,7]),
    ('manufacturing', 'B2B manufacturing', ARRAY[1,2,6]),
    ('export', 'Export business', ARRAY[1,4,2]),
    ('ecommerce', 'Online store', ARRAY[0,4,5,8]),
    ('grocery', 'Grocery store', ARRAY[0,4,6]),
    ('bakery', 'Bakery', ARRAY[3,5,6]),
    ('insurance', 'Insurance agency', ARRAY[1,2,7]),
    ('lending', 'Loans / lending', ARRAY[1,2,7]),
    ('tax', 'Tax & accounting', ARRAY[1,3,7]),
    ('legal', 'Legal services', ARRAY[1,3,2]),
    ('digital-marketing', 'Digital marketing agency', ARRAY[1,3,7]),
    ('software', 'Software / IT services', ARRAY[1,3,2]),
    ('nonprofit', 'Nonprofit', ARRAY[0,2,8]),
    ('home-services', 'Home services', ARRAY[3,5,7]),
    ('pets', 'Pet shop / grooming', ARRAY[3,6,8])
)
INSERT INTO "FlowTemplate" ("id", "slug", "name", "industry", "description", "definition", "isPublic", "updatedAt")
SELECT
  'builtin-industry-' || industry.slug || '-' || workflow.slug,
  'industry-' || industry.slug || '-' || workflow.slug,
  starter."name" || ' · ' || industry.name,
  industry.slug,
  starter."description",
  starter."definition",
  TRUE,
  CURRENT_TIMESTAMP
FROM industry
JOIN workflow ON workflow.kind = ANY(industry.kinds)
JOIN "FlowTemplate" starter ON starter.slug = workflow.slug AND starter.id = 'builtin-' || workflow.slug
ON CONFLICT ("slug") DO NOTHING;
