-- Up Migration

-- Campos de planejamento do processo Agile do Azure Boards.
--   História de usuário e bug: Story Points (coluna estimate).
--   Feature e épico: Effort (coluna estimate).
--   Tarefa e bug: Original Estimate, Remaining Work e Completed Work, em horas.
--   Tarefa: Activity e estado próprio (New, Active, Closed).
-- Tarefas são filhas de uma história ou bug e aparecem como checklist no cartão do pai:
-- não ocupam coluna, raia nem posição no quadro.

CREATE TYPE task_state AS ENUM ('new', 'active', 'closed');
CREATE TYPE task_activity AS ENUM (
  'deployment', 'design', 'development', 'documentation', 'requirements', 'testing'
);

ALTER TABLE work_items
  ADD COLUMN original_estimate numeric(7, 2) CHECK (original_estimate IS NULL OR original_estimate >= 0),
  ADD COLUMN remaining_work    numeric(7, 2) CHECK (remaining_work IS NULL OR remaining_work >= 0),
  ADD COLUMN completed_work    numeric(7, 2) CHECK (completed_work IS NULL OR completed_work >= 0),
  ADD COLUMN activity          task_activity,
  ADD COLUMN task_state        task_state,
  ALTER COLUMN column_id DROP NOT NULL,
  ALTER COLUMN swimlane_id DROP NOT NULL,
  ALTER COLUMN position DROP NOT NULL;

ALTER TABLE work_items
  -- Só a tarefa fica fora do quadro, e só ela tem estado próprio.
  ADD CONSTRAINT work_items_task_off_board CHECK (
    (type = 'task') = (column_id IS NULL AND swimlane_id IS NULL AND position IS NULL)
  ),
  ADD CONSTRAINT work_items_task_state CHECK ((type = 'task') = (task_state IS NOT NULL)),
  ADD CONSTRAINT work_items_task_activity CHECK (type = 'task' OR activity IS NULL),
  -- Tarefa não tem Story Points nem Effort.
  ADD CONSTRAINT work_items_task_no_points CHECK (type <> 'task' OR estimate IS NULL),
  -- Horas só em tarefa e bug.
  ADD CONSTRAINT work_items_hours_types CHECK (
    type IN ('task', 'bug')
    OR (original_estimate IS NULL AND remaining_work IS NULL AND completed_work IS NULL)
  );

-- As tarefas de uma história ou bug, para a checklist do cartão.
CREATE INDEX work_item_links_parent_source_idx ON work_item_links (source_id) WHERE type = 'parent';

-- A checklist de texto deu lugar às tarefas filhas, como no Azure Boards.
DROP TABLE checklist_items;

-- Down Migration

CREATE TABLE checklist_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  text        text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 500),
  done        boolean NOT NULL DEFAULT false,
  position    numeric NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX checklist_items_item_idx ON checklist_items (item_id, position);
CREATE TRIGGER checklist_items_set_updated_at BEFORE UPDATE ON checklist_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP INDEX work_item_links_parent_source_idx;
DELETE FROM work_items WHERE type = 'task';
ALTER TABLE work_items
  DROP CONSTRAINT work_items_hours_types,
  DROP CONSTRAINT work_items_task_no_points,
  DROP CONSTRAINT work_items_task_activity,
  DROP CONSTRAINT work_items_task_state,
  DROP CONSTRAINT work_items_task_off_board,
  ALTER COLUMN position SET NOT NULL,
  ALTER COLUMN swimlane_id SET NOT NULL,
  ALTER COLUMN column_id SET NOT NULL,
  DROP COLUMN task_state,
  DROP COLUMN activity,
  DROP COLUMN completed_work,
  DROP COLUMN remaining_work,
  DROP COLUMN original_estimate;
DROP TYPE task_activity;
DROP TYPE task_state;
