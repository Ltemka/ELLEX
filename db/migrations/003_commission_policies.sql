-- Append-only monthly commission policies. Apply once to D1 before opening Admin.
CREATE TABLE IF NOT EXISTS commission_policy_versions (
  version INTEGER PRIMARY KEY AUTOINCREMENT,
  effective_month TEXT NOT NULL CHECK(length(effective_month)=7),
  policy_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_commission_policy_effective
  ON commission_policy_versions(effective_month DESC, version DESC);
