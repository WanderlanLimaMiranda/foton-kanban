-- Up Migration

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Mantém updated_at em todas as tabelas.
CREATE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TYPE org_role AS ENUM ('admin', 'member');
CREATE TYPE project_role AS ENUM ('viewer', 'member', 'admin');
CREATE TYPE work_item_type AS ENUM ('story', 'bug', 'task', 'feature', 'epic');
CREATE TYPE column_state AS ENUM ('todo', 'in_progress', 'done');
CREATE TYPE swimlane_kind AS ENUM ('standard', 'expedite');
CREATE TYPE link_type AS ENUM ('parent', 'related', 'blocks', 'duplicate');
CREATE TYPE column_subarea AS ENUM ('doing', 'done');

-- Pessoas ------------------------------------------------------------------

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  email         text NOT NULL CHECK (email = lower(email)),
  password_hash text NOT NULL,
  avatar_url    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_key ON users (email);

CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Tokens da mesma cadeia de rotação compartilham a família; reuso revoga a família inteira.
  family_id   uuid NOT NULL,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

-- Organização e componentes -----------------------------------------------

CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Componentes da organização.
CREATE TABLE memberships (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role            org_role NOT NULL DEFAULT 'member',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships (user_id);

-- Projetos e equipe --------------------------------------------------------

CREATE TABLE projects (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  key             text NOT NULL CHECK (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  description     text,
  archived        boolean NOT NULL DEFAULT false,
  item_seq        integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, key),
  -- Alvo das chaves compostas que amarram a equipe à organização do projeto.
  UNIQUE (id, organization_id)
);

-- A equipe do projeto: componentes da organização vinculados com um papel.
CREATE TABLE project_members (
  project_id      uuid NOT NULL,
  organization_id uuid NOT NULL,
  user_id         uuid NOT NULL,
  role            project_role NOT NULL DEFAULT 'member',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id),
  FOREIGN KEY (project_id, organization_id)
    REFERENCES projects (id, organization_id) ON DELETE CASCADE,
  -- Só componentes da organização entram no projeto; sair da organização tira de todos os projetos.
  FOREIGN KEY (organization_id, user_id)
    REFERENCES memberships (organization_id, user_id) ON DELETE CASCADE
);
CREATE INDEX project_members_user_idx ON project_members (user_id);

-- Quadros ------------------------------------------------------------------

CREATE TABLE boards (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, project_id)
);
CREATE INDEX boards_project_idx ON boards (project_id);

CREATE TABLE board_columns (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id           uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name               text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  position           integer NOT NULL,
  wip_limit          integer CHECK (wip_limit IS NULL OR wip_limit > 0),
  wip_hard           boolean NOT NULL DEFAULT false,
  wip_policy         text,
  state              column_state NOT NULL,
  is_split           boolean NOT NULL DEFAULT false,
  definition_of_done text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, board_id),
  UNIQUE (board_id, position) DEFERRABLE INITIALLY DEFERRED,
  CHECK (NOT wip_hard OR wip_limit IS NOT NULL)
);

CREATE TABLE swimlanes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  position    integer NOT NULL,
  kind        swimlane_kind NOT NULL DEFAULT 'standard',
  is_default  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, board_id),
  UNIQUE (board_id, position) DEFERRABLE INITIALLY DEFERRED
);
-- No máximo uma raia padrão por quadro.
CREATE UNIQUE INDEX swimlanes_one_default_idx ON swimlanes (board_id) WHERE is_default;

-- Itens de trabalho --------------------------------------------------------

CREATE TABLE work_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number          integer NOT NULL CHECK (number > 0),
  board_id        uuid NOT NULL,
  type            work_item_type NOT NULL DEFAULT 'story',
  title           text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 255),
  description     text,
  column_id       uuid NOT NULL,
  is_column_done  boolean NOT NULL DEFAULT false,
  swimlane_id     uuid NOT NULL,
  position        numeric NOT NULL,
  priority        smallint NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 4),
  assignee_id     uuid,
  created_by      uuid NOT NULL REFERENCES users (id),
  estimate        numeric(6, 2) CHECK (estimate IS NULL OR estimate >= 0),
  blocked         boolean NOT NULL DEFAULT false,
  blocked_reason  text,
  tags            text[] NOT NULL DEFAULT '{}',
  started_at      timestamptz,
  completed_at    timestamptz,
  version         integer NOT NULL DEFAULT 1,
  deleted_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number),
  UNIQUE (id, project_id),
  -- O quadro pertence ao projeto do item.
  FOREIGN KEY (board_id, project_id) REFERENCES boards (id, project_id),
  -- Coluna e raia pertencem ao quadro do item.
  FOREIGN KEY (column_id, board_id) REFERENCES board_columns (id, board_id),
  FOREIGN KEY (swimlane_id, board_id) REFERENCES swimlanes (id, board_id),
  -- O responsável é membro do projeto; ao sair da equipe, o item fica sem responsável.
  FOREIGN KEY (project_id, assignee_id)
    REFERENCES project_members (project_id, user_id) ON DELETE SET NULL (assignee_id)
);
CREATE INDEX work_items_cell_idx ON work_items (board_id, column_id, swimlane_id, position)
  WHERE deleted_at IS NULL;
CREATE INDEX work_items_assignee_idx ON work_items (assignee_id) WHERE deleted_at IS NULL;
CREATE INDEX work_items_type_idx ON work_items (board_id, type) WHERE deleted_at IS NULL;
CREATE INDEX work_items_priority_idx ON work_items (board_id, priority) WHERE deleted_at IS NULL;
CREATE INDEX work_items_tags_idx ON work_items USING gin (tags);

-- A subárea "feito" só existe em coluna dividida.
CREATE FUNCTION check_column_done() RETURNS trigger AS $$
DECLARE
  split boolean;
BEGIN
  IF NEW.is_column_done THEN
    SELECT is_split INTO split FROM board_columns WHERE id = NEW.column_id;
    IF NOT coalesce(split, false) THEN
      RAISE EXCEPTION 'is_column_done exige coluna dividida'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'work_items_column_done_requires_split';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER work_items_check_column_done
  BEFORE INSERT OR UPDATE OF is_column_done, column_id ON work_items
  FOR EACH ROW EXECUTE FUNCTION check_column_done();

CREATE TABLE work_item_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL,
  source_id   uuid NOT NULL,
  target_id   uuid NOT NULL,
  type        link_type NOT NULL,
  created_by  uuid NOT NULL REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (source_id <> target_id),
  UNIQUE (source_id, target_id, type),
  -- Origem e destino no mesmo projeto.
  FOREIGN KEY (source_id, project_id) REFERENCES work_items (id, project_id) ON DELETE CASCADE,
  FOREIGN KEY (target_id, project_id) REFERENCES work_items (id, project_id) ON DELETE CASCADE
);
-- Para 'parent', a origem é o pai e o destino é o filho: cada item tem no máximo um pai.
CREATE UNIQUE INDEX work_item_links_one_parent_idx ON work_item_links (target_id) WHERE type = 'parent';
CREATE INDEX work_item_links_target_idx ON work_item_links (target_id);

CREATE TABLE comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users (id),
  body        text NOT NULL CHECK (length(btrim(body)) > 0),
  mentions    uuid[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_item_idx ON comments (item_id, created_at);

CREATE TABLE attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  author_id   uuid NOT NULL REFERENCES users (id),
  file_name   text NOT NULL,
  mime_type   text NOT NULL,
  size_bytes  bigint NOT NULL CHECK (size_bytes BETWEEN 0 AND 62914560),
  storage_path text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_item_idx ON attachments (item_id);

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

-- Histórico e métricas -----------------------------------------------------

CREATE TABLE activity_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users (id),
  field       text NOT NULL,
  old_value   jsonb,
  new_value   jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_log_item_idx ON activity_log (item_id, created_at);

CREATE TABLE column_transitions (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES work_items (id) ON DELETE CASCADE,
  board_id    uuid NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
  column_id   uuid NOT NULL REFERENCES board_columns (id) ON DELETE CASCADE,
  subarea     column_subarea,
  entered_at  timestamptz NOT NULL DEFAULT now(),
  left_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (left_at IS NULL OR left_at >= entered_at)
);
-- Cada item tem no máximo uma passagem aberta.
CREATE UNIQUE INDEX column_transitions_open_idx ON column_transitions (item_id) WHERE left_at IS NULL;
CREATE INDEX column_transitions_board_idx ON column_transitions (board_id, entered_at);

CREATE TABLE audit_log (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id      uuid REFERENCES projects (id) ON DELETE SET NULL,
  actor_id        uuid REFERENCES users (id),
  action          text NOT NULL,
  target_type     text NOT NULL,
  target_id       text,
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_org_idx ON audit_log (organization_id, created_at);

-- Triggers de updated_at ---------------------------------------------------

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'users', 'refresh_tokens', 'organizations', 'memberships', 'projects', 'project_members',
    'boards', 'board_columns', 'swimlanes', 'work_items', 'work_item_links', 'comments',
    'attachments', 'checklist_items', 'activity_log', 'column_transitions', 'audit_log'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t || '_set_updated_at', t
    );
  END LOOP;
END;
$$;

-- Down Migration

DROP TABLE IF EXISTS audit_log, column_transitions, activity_log, checklist_items, attachments,
  comments, work_item_links, work_items, swimlanes, board_columns, boards, project_members,
  projects, memberships, organizations, refresh_tokens, users CASCADE;
DROP FUNCTION IF EXISTS check_column_done();
DROP FUNCTION IF EXISTS set_updated_at();
DROP TYPE IF EXISTS column_subarea, link_type, swimlane_kind, column_state, work_item_type,
  project_role, org_role;
