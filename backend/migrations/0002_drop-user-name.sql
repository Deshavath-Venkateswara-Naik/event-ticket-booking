-- Up Migration

-- Registration takes only email, password and role.
ALTER TABLE users DROP COLUMN name;

-- Down Migration

ALTER TABLE users ADD COLUMN name text NOT NULL DEFAULT '';
