CREATE TABLE classifieds_favorites ( user_id TEXT NOT NULL, profile_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, profile_id) );
CREATE INDEX classifieds_favorites_profile ON classifieds_favorites (profile_id, created_at);
CREATE TRIGGER classifieds_profile_favorites AFTER DELETE ON classifieds_records WHEN OLD.kind = 'profile' BEGIN DELETE FROM classifieds_favorites WHERE profile_id = OLD.id; END;
