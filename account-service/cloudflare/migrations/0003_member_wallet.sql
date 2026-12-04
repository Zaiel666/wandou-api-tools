CREATE TABLE member_wallet_settings (
  id INTEGER PRIMARY KEY CHECK (id=1),
  image_price INTEGER NOT NULL CHECK (image_price BETWEEN 0 AND 10000),
  daily_limit INTEGER NOT NULL CHECK (daily_limit BETWEEN 0 AND 10),
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1))
);
INSERT INTO member_wallet_settings VALUES (1,0,0,0);

CREATE TABLE member_image_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  request_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  prompt_hash TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
  created INTEGER NOT NULL,
  started INTEGER,
  finished INTEGER,
  image_type TEXT,
  image_bytes INTEGER,
  image_expires INTEGER,
  UNIQUE(user_id,request_id)
);
CREATE INDEX member_image_jobs_by_user ON member_image_jobs(user_id,created DESC);
CREATE INDEX member_image_jobs_by_status ON member_image_jobs(status,created);
CREATE INDEX member_image_jobs_created ON member_image_jobs(created);
CREATE INDEX member_image_jobs_expiry ON member_image_jobs(image_expires);

CREATE TABLE member_wallet_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('credit','reserve','release')),
  reference TEXT NOT NULL,
  credits INTEGER NOT NULL CHECK (
    (kind='reserve' AND credits < 0) OR (kind IN ('credit','release') AND credits > 0)
  ),
  paid_cents INTEGER NOT NULL DEFAULT 0 CHECK ((kind='credit' AND paid_cents > 0) OR (kind<>'credit' AND paid_cents=0)),
  administrator_id TEXT REFERENCES users(id),
  created INTEGER NOT NULL,
  UNIQUE(kind,reference)
);
CREATE INDEX member_wallet_entries_user ON member_wallet_entries(user_id,kind,id DESC);

CREATE TABLE member_image_chunks (
  job_id TEXT NOT NULL REFERENCES member_image_jobs(id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  bytes BLOB NOT NULL,
  PRIMARY KEY(job_id,part)
);

CREATE TRIGGER member_image_job_reserve AFTER INSERT ON member_image_jobs
BEGIN
  INSERT INTO member_wallet_entries(user_id,kind,reference,credits,created)
    VALUES (NEW.user_id,'reserve',NEW.id,-NEW.price,NEW.created);
END;

CREATE TRIGGER member_image_job_release AFTER UPDATE OF status ON member_image_jobs
WHEN NEW.status='failed' AND OLD.status IN ('queued','running')
BEGIN
  INSERT INTO member_wallet_entries(user_id,kind,reference,credits,created)
    VALUES (NEW.user_id,'release',NEW.id,NEW.price,NEW.finished);
END;
