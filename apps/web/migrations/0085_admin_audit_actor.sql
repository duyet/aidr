-- Who ran each admin action: "admin-token", "clerk:<sub>" or "mcp". Null on rows
-- written before this column existed and on actions not yet attributed.
ALTER TABLE admin_audit ADD COLUMN actor TEXT;
