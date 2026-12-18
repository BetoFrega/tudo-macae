CREATE INDEX classifieds_referred_created ON classifieds_records (kind, json_extract(body, '$.referredBy'), json_extract(body, '$.createdAt') DESC, namespace DESC, id DESC);
