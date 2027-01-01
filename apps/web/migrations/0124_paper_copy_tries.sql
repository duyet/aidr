-- How many times today our check refused a paper explanation, and the
-- reason, so the next try is not the same request. A provider outage does
-- not write a row, so that paper still retries every hour. The note is our
-- own reason, never the model's text.
CREATE TABLE IF NOT EXISTS paper_copy_tries (
  date TEXT PRIMARY KEY,
  tries INTEGER NOT NULL,
  note TEXT,
  updated_at INTEGER NOT NULL
);
