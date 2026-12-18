-- Rate limits (functions/lib/rateLimit.js): one row per action, window length and visitor.
-- The limiter creates this table itself if it is missing, so a deploy never waits on it.
CREATE TABLE IF NOT EXISTS rate_limits (
  key          TEXT    PRIMARY KEY,   -- '<action>:<window seconds>:<visitor network address>'
  window_start INTEGER NOT NULL,      -- unix ms
  count        INTEGER NOT NULL
);
