-- Workspace-scoped Goals & OKRs.
-- Additive only: creates independent goal and key-result records without changing task data.

CREATE TABLE IF NOT EXISTS workspace_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('draft', 'active', 'at_risk', 'completed', 'archived')),
  owner_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  start_date DATE,
  due_date DATE,
  created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workspace_goals_date_range_check
    CHECK (start_date IS NULL OR due_date IS NULL OR due_date >= start_date),
  CONSTRAINT workspace_goals_workspace_id_id_key UNIQUE (workspace_id, id)
);

CREATE TABLE IF NOT EXISTS workspace_key_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  goal_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  description TEXT NOT NULL DEFAULT '',
  metric_type TEXT NOT NULL DEFAULT 'number'
    CHECK (metric_type IN ('number', 'percentage', 'currency', 'boolean')),
  unit TEXT NOT NULL DEFAULT '',
  start_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  current_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  target_value NUMERIC(14,2) NOT NULL,
  owner_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  created_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workspace_key_results_distinct_target_check CHECK (target_value <> start_value),
  CONSTRAINT workspace_key_results_workspace_goal_fk
    FOREIGN KEY (workspace_id, goal_id)
    REFERENCES workspace_goals (workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS workspace_goals_workspace_status_due_idx
  ON workspace_goals (workspace_id, status, due_date);
CREATE INDEX IF NOT EXISTS workspace_goals_workspace_owner_idx
  ON workspace_goals (workspace_id, owner_user_id);
CREATE INDEX IF NOT EXISTS workspace_key_results_goal_position_idx
  ON workspace_key_results (workspace_id, goal_id, position, created_at);
CREATE INDEX IF NOT EXISTS workspace_key_results_workspace_owner_idx
  ON workspace_key_results (workspace_id, owner_user_id);
