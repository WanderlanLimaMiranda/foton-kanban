-- Up Migration

-- Todo limite de WIP bloqueia a entrada na coluna: a opção por coluna deixa de existir.
-- A restrição "rígido exige limite" sai junto com a coluna.
ALTER TABLE board_columns DROP COLUMN wip_hard;

-- Down Migration

ALTER TABLE board_columns ADD COLUMN wip_hard boolean NOT NULL DEFAULT false;
UPDATE board_columns SET wip_hard = true WHERE wip_limit IS NOT NULL;
ALTER TABLE board_columns
  ADD CONSTRAINT board_columns_check CHECK (NOT wip_hard OR wip_limit IS NOT NULL);
