CREATE INDEX classifieds_point_spends_ad ON classifieds_point_spends (ad_id);
ALTER TABLE classifieds_point_spends ADD COLUMN released_at INTEGER;
