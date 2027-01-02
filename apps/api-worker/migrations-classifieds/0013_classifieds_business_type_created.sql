CREATE TABLE classifieds_business_type_created ( profile_id TEXT PRIMARY KEY, text TEXT NOT NULL, created_at INTEGER NOT NULL, category_id TEXT, subcategory_id TEXT, previous_areas TEXT );
CREATE TRIGGER classifieds_profile_business_type_created AFTER DELETE ON classifieds_records WHEN OLD.kind = 'profile' BEGIN DELETE FROM classifieds_business_type_created WHERE profile_id = OLD.id; END;
