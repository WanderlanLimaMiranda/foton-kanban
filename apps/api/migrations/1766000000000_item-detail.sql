-- Up Migration

-- Ciclos de pai são rejeitados no banco. A trava por projeto serializa inserções concorrentes,
-- que de outro modo poderiam fechar um ciclo sem que nenhuma das duas o enxergasse.
CREATE FUNCTION check_parent_cycle() RETURNS trigger AS $$
DECLARE
  found boolean;
BEGIN
  IF NEW.type <> 'parent' THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('work_item_links:' || NEW.project_id::text));
  -- O novo filho (target) não pode ser ancestral do novo pai (source).
  WITH RECURSIVE ancestors(id) AS (
    SELECT l.source_id FROM work_item_links l
     WHERE l.type = 'parent' AND l.target_id = NEW.source_id
    UNION
    SELECT l.source_id FROM work_item_links l
      JOIN ancestors a ON l.target_id = a.id
     WHERE l.type = 'parent'
  )
  SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = NEW.target_id) INTO found;
  IF found THEN
    RAISE EXCEPTION 'o vínculo de pai formaria um ciclo'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'work_item_links_parent_cycle';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER work_item_links_parent_cycle
  BEFORE INSERT OR UPDATE ON work_item_links
  FOR EACH ROW EXECUTE FUNCTION check_parent_cycle();

-- "Relacionado" é simétrico: grava-se uma só direção, com a origem sendo o menor id.
ALTER TABLE work_item_links
  ADD CONSTRAINT work_item_links_related_ordered CHECK (type <> 'related' OR source_id < target_id);

-- Histórico paginado do mais recente para o mais antigo.
CREATE INDEX activity_log_item_id_idx ON activity_log (item_id, id DESC);

-- Down Migration

DROP INDEX activity_log_item_id_idx;
ALTER TABLE work_item_links DROP CONSTRAINT work_item_links_related_ordered;
DROP TRIGGER work_item_links_parent_cycle ON work_item_links;
DROP FUNCTION check_parent_cycle();
