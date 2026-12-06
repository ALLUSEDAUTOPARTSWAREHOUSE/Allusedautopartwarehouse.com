-- Recover only the existing Trustpilot links/public business ID from the preserved
-- AUAPW staging source, checked against Trustpilot's own profile and review link.
-- This is source recovery, not a fabricated owner approval or API connection.
-- Existing administrator configuration is never overwritten. No reviews or metrics
-- are imported from a webpage, and no provider API is enabled by this migration.
INSERT INTO ops_review_connections(provider,revision,config_json,updated_at,updated_by)
VALUES('trustpilot','7890c81a-85fb-476c-a461-8a099fa60956',
  '{"listingUrl":"https://www.trustpilot.com/review/auapw.com","reviewUrl":"https://www.trustpilot.com/evaluate/auapw.com","placeId":null,"businessUnitId":"6a6515f5c4451f46c7e92bca","listingConfirmed":true,"publicEnabled":true,"apiEnabled":false}',
  strftime('%Y-%m-%dT%H:%M:%fZ','now'),'system:source-recovery')
ON CONFLICT(provider) DO NOTHING;
INSERT INTO ops_review_events(id,provider,actor_id,actor_name,actor_email,actor_role,payload_hash,previous_version,next_version,response_json,created_at)
SELECT '74d956ba-1097-48f5-80cf-6d3782c2d257','trustpilot','system:source-recovery','Existing source recovery','','system',
  'c80bd1fc1f1bc945fe9200bef784ce3419cbf2f7637850b8d4445b8996a6464b',NULL,'93357886542bbf8f80aabf53326ed0b32735e6a363a736a216d54bb7a2e08d57',
  '{"requestId":"74d956ba-1097-48f5-80cf-6d3782c2d257","intent":"configure","provider":"trustpilot","version":"93357886542bbf8f80aabf53326ed0b32735e6a363a736a216d54bb7a2e08d57","values":{"listingUrl":"https://www.trustpilot.com/review/auapw.com","reviewUrl":"https://www.trustpilot.com/evaluate/auapw.com","placeId":null,"businessUnitId":"6a6515f5c4451f46c7e92bca","listingConfirmed":true,"publicEnabled":true,"apiEnabled":false},"message":"Recovered the previously configured official Trustpilot listing and customer review link. API retrieval remains disabled; no provider connection or rating is claimed."}',updated_at
FROM ops_review_connections WHERE provider='trustpilot' AND revision='7890c81a-85fb-476c-a461-8a099fa60956' AND updated_by='system:source-recovery'
ON CONFLICT(id) DO NOTHING;
