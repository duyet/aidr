-- Which stories a device wants trending alerts for. A comma list of interest
-- ids (apps/web/src/lib/interests.json), filled only while the reader has
-- "Only my topics" on. Empty means every story. The row stays anonymous: no
-- account column, and the topics go when the device is deleted or re-registers.
ALTER TABLE push_devices ADD COLUMN topics TEXT NOT NULL DEFAULT '';
