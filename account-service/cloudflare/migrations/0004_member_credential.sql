CREATE TABLE member_provider_key (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  updated INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK(phase IN ('idle','queued','running','passed','failed')),
  probe_id TEXT,
  probe_queued INTEGER,
  probe_started INTEGER
);
