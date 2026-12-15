-- Up Migration

-- Políticas explícitas em texto: as regras gerais do quadro e a regra de cada raia.
ALTER TABLE boards ADD COLUMN policy text;
ALTER TABLE swimlanes ADD COLUMN policy text;

-- Down Migration

ALTER TABLE swimlanes DROP COLUMN policy;
ALTER TABLE boards DROP COLUMN policy;
