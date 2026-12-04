ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT '';

ALTER TABLE sessions ADD COLUMN session_id TEXT;
ALTER TABLE sessions ADD COLUMN created_at INTEGER;
UPDATE sessions SET session_id = lower(hex(randomblob(16))) WHERE session_id IS NULL;
CREATE UNIQUE INDEX sessions_public_id ON sessions(session_id);
CREATE INDEX sessions_user ON sessions(user_id, expires_at);
