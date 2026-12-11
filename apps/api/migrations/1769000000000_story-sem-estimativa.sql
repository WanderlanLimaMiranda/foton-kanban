-- Up Migration

-- A história não tem estimativa própria: é estimada pelas horas das tarefas filhas.
UPDATE work_items SET estimate = NULL WHERE type = 'story' AND estimate IS NOT NULL;

ALTER TABLE work_items DROP CONSTRAINT work_items_task_no_points;
ALTER TABLE work_items
  ADD CONSTRAINT work_items_estimate_types CHECK (type NOT IN ('task', 'story') OR estimate IS NULL);

-- Down Migration

ALTER TABLE work_items DROP CONSTRAINT work_items_estimate_types;
ALTER TABLE work_items
  ADD CONSTRAINT work_items_task_no_points CHECK (type <> 'task' OR estimate IS NULL);
