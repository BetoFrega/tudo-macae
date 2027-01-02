CREATE TABLE classifieds_business_type_requests ( profile_id TEXT PRIMARY KEY, text TEXT NOT NULL, requested_at INTEGER NOT NULL, closed_at INTEGER );
CREATE INDEX classifieds_business_type_requests_pending ON classifieds_business_type_requests (requested_at, profile_id) WHERE closed_at IS NULL;
CREATE TRIGGER classifieds_profile_business_type_requests AFTER DELETE ON classifieds_records WHEN OLD.kind = 'profile' BEGIN DELETE FROM classifieds_business_type_requests WHERE profile_id = OLD.id; END;
