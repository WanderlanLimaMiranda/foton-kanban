-- Up Migration

-- Pontos de compromisso e de entrega do quadro. As colunas antes do compromisso formam o
-- upstream (opções); a partir dele, o downstream (trabalho assumido). As duas colunas precisam
-- ser do próprio quadro, e uma coluna que é ponto não pode ser excluída sem antes trocar o ponto.
ALTER TABLE boards
  ADD COLUMN commitment_column_id uuid,
  ADD COLUMN delivery_column_id uuid,
  ADD CONSTRAINT boards_commitment_column_fk
    FOREIGN KEY (commitment_column_id, id) REFERENCES board_columns (id, board_id),
  ADD CONSTRAINT boards_delivery_column_fk
    FOREIGN KEY (delivery_column_id, id) REFERENCES board_columns (id, board_id);

-- Quadros existentes: compromisso na primeira coluna em andamento, entrega na primeira concluída.
UPDATE boards b SET
  commitment_column_id = (SELECT c.id FROM board_columns c
                           WHERE c.board_id = b.id AND c.state = 'in_progress'
                           ORDER BY c.position LIMIT 1),
  delivery_column_id = (SELECT c.id FROM board_columns c
                         WHERE c.board_id = b.id AND c.state = 'done'
                         ORDER BY c.position LIMIT 1);

-- Exclusão lógica de colunas: apagar a coluna apagaria em cascata as passagens por ela
-- (column_transitions), e o fluxo cumulativo e os tempos perderiam história. A coluna excluída
-- recebe uma posição negativa única e deixa de aparecer no quadro.
ALTER TABLE board_columns
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT board_columns_deleted_position CHECK ((deleted_at IS NULL) = (position > 0));

-- Descarte de opções do upstream: o item sai do quadro sem contar como concluído nem excluído.
ALTER TABLE work_items
  ADD COLUMN discarded_at timestamptz,
  ADD COLUMN discard_reason text,
  ADD CONSTRAINT work_items_discard_reason_required
    CHECK (discarded_at IS NULL OR length(btrim(coalesce(discard_reason, ''))) BETWEEN 1 AND 500);

-- Preferências da pessoa (tema, quadro inicial, menu recolhido).
ALTER TABLE users ADD COLUMN preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Down Migration

ALTER TABLE users DROP COLUMN preferences;
ALTER TABLE board_columns
  DROP CONSTRAINT board_columns_deleted_position,
  DROP COLUMN deleted_at;
ALTER TABLE work_items
  DROP CONSTRAINT work_items_discard_reason_required,
  DROP COLUMN discard_reason,
  DROP COLUMN discarded_at;
ALTER TABLE boards
  DROP CONSTRAINT boards_delivery_column_fk,
  DROP CONSTRAINT boards_commitment_column_fk,
  DROP COLUMN delivery_column_id,
  DROP COLUMN commitment_column_id;
