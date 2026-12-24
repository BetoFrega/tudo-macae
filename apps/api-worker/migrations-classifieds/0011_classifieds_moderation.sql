CREATE INDEX classifieds_hidden_profile ON classifieds_records (id) WHERE kind = 'profile' AND json_type(body, '$.moderation') IS NOT NULL;
UPDATE classifieds_records SET body = json_set(body, '$.createdAt', json_extract(body, '$.at')) WHERE kind = 'audit' AND namespace = '' AND json_type(body, '$.createdAt') IS NULL AND json_type(body, '$.at') = 'integer';
