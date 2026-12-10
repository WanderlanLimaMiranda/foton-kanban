/**
 * Seed de demonstração. Cria uma organização com oito componentes, dois projetos que compartilham
 * pessoas com papéis diferentes, três quadros e itens com quatro semanas de histórico.
 * Recusa rodar se a organização de demonstração já existir.
 */
import { WORK_ITEM_TYPES, type WorkItemType } from '@foton/shared';
import { loadConfig } from './config';
import { createPool, tx, type Client } from './db';
import { hashPassword } from './lib/password';
import { createBoardWithDefaults } from './services/boards';

export const SEED_PASSWORD = 'kanban123';
const ORG_SLUG = 'foton';
const DAY = 24 * 60 * 60 * 1000;

const PEOPLE = [
  { name: 'Ana Ribeiro', email: 'ana@foton.test' },
  { name: 'Bruno Costa', email: 'bruno@foton.test' },
  { name: 'Carla Mendes', email: 'carla@foton.test' },
  { name: 'Diego Alves', email: 'diego@foton.test' },
  { name: 'Elisa Prado', email: 'elisa@foton.test' },
  { name: 'Fábio Nunes', email: 'fabio@foton.test' },
  { name: 'Gabriela Lima', email: 'gabriela@foton.test' },
  { name: 'Henrique Sá', email: 'henrique@foton.test' },
];

const TITLES = [
  'Login com SSO corporativo',
  'Exportar relatório de horas em CSV',
  'Erro 500 ao salvar anexo grande',
  'Notificação por e-mail de menção',
  'Filtro por tag no quadro',
  'Ajustar contraste do tema escuro',
  'Cadastro de centro de custo',
  'Paginação na listagem de contratos',
  'Timeout na integração com o ERP',
  'Histórico de alterações do contrato',
  'Tela de configuração de colunas',
  'Importar planilha de fornecedores',
  'Corrigir cálculo de dias úteis',
  'Webhook de item concluído',
  'Página de status do sistema',
  'Revisar permissões de visualizador',
  'Atalhos de teclado no quadro',
  'Compressão de imagens no upload',
  'Busca por número do processo',
  'Auditoria de ações administrativas',
  'Dashboard de indicadores do mês',
  'Migrar fila de e-mails',
  'Validação de CNPJ no cadastro',
  'Cache das consultas de catálogo',
  'Remover dependência descontinuada',
  'Documentar API de integração',
  'Assinatura digital de documentos',
  'Log estruturado nas filas',
  'Reprocessar notas rejeitadas',
  'Tela de boas-vindas para novos usuários',
  'Ajuste de layout no celular',
  'Alerta de prazo de contrato',
];

const TAGS = ['frontend', 'backend', 'infra', 'segurança', 'ux', 'integração', 'dados'];

/** Gerador pseudoaleatório determinístico, para o seed ser reproduzível. */
function rng(seed: number) {
  // mulberry32
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Pesos das oito colunas padrão, na ordem. */
const COLUMN_WEIGHTS = [4, 3, 3, 3, 2, 2, 2, 9];

function weightedIndex(r: number, weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  for (const [i, w] of weights.entries()) {
    acc += w / total;
    if (r < acc) return i;
  }
  return weights.length - 1;
}

interface Ctx {
  client: Client;
  rand: () => number;
  pick: <T>(list: readonly T[]) => T;
}

interface ColumnInfo {
  id: string;
  name: string;
  state: 'todo' | 'in_progress' | 'done';
  is_split: boolean;
}

async function seedItems(
  ctx: Ctx,
  opts: {
    projectId: string;
    boardId: string;
    count: number;
    titleOffset: number;
    memberIds: string[];
    creatorId: string;
  },
) {
  const { client, rand, pick } = ctx;
  const columns = (
    await client.query<ColumnInfo>(
      'SELECT id, name, state, is_split FROM board_columns WHERE board_id = $1 ORDER BY position',
      [opts.boardId],
    )
  ).rows;
  const lanes = (
    await client.query<{ id: string; kind: string }>(
      'SELECT id, kind FROM swimlanes WHERE board_id = $1 ORDER BY position',
      [opts.boardId],
    )
  ).rows;
  const standardLane = lanes.find((l) => l.kind === 'standard')!.id;
  const expediteLane = lanes.find((l) => l.kind === 'expedite')?.id;
  const now = Date.now();
  const cellCount = new Map<string, number>();

  for (let i = 0; i < opts.count; i++) {
    // Peso por coluna: fila na entrada, trabalho espalhado no meio e bastante concluído.
    const target = weightedIndex(rand(), COLUMN_WEIGHTS);
    const stale = i % 6 === 0 && target > 0 && target < columns.length - 1;
    const createdAt = now - (stale ? 14 + rand() * 14 : 3 + rand() * 25) * DAY;
    // Linha do tempo: entradas espaçadas entre a criação e o "agora" (ou bem antes, se parado).
    const end = stale ? now - (6 + rand() * 4) * DAY : now - rand() * DAY;
    const span = Math.max(end - createdAt, DAY);
    const times = Array.from({ length: target + 1 }, (_, k) =>
      k === 0 ? createdAt : createdAt + (span * (k + rand() * 0.5)) / (target + 1),
    );

    const column = columns[target]!;
    const lane = expediteLane && i % 9 === 4 ? expediteLane : standardLane;
    const isColumnDone = column.is_split && rand() < 0.4;
    const cellKey = `${column.id}:${lane}:${isColumnDone}`;
    const position = ((cellCount.get(cellKey) ?? 0) + 1) * 1024;
    cellCount.set(cellKey, (cellCount.get(cellKey) ?? 0) + 1);

    const firstProgress = columns.findIndex((c) => c.state === 'in_progress');
    const firstDone = columns.findIndex((c) => c.state === 'done');
    const startedAt = target >= firstProgress ? new Date(times[firstProgress]!) : null;
    const completedAt = target >= firstDone ? new Date(times[firstDone]!) : null;
    const type: WorkItemType =
      i % 7 === 2 ? 'bug' : i % 11 === 5 ? 'task' : pick(WORK_ITEM_TYPES.slice(0, 3));
    const blocked = i % 8 === 3 && target > 1 && target < columns.length - 1;
    const assignee = target === 0 && rand() < 0.5 ? null : pick(opts.memberIds);

    const seq = await client.query<{ item_seq: number }>(
      'UPDATE projects SET item_seq = item_seq + 1 WHERE id = $1 RETURNING item_seq',
      [opts.projectId],
    );
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO work_items (project_id, number, board_id, type, title, column_id, is_column_done,
                               swimlane_id, position, priority, assignee_id, created_by, estimate,
                               blocked, blocked_reason, tags, started_at, completed_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
      [
        opts.projectId,
        seq.rows[0]!.item_seq,
        opts.boardId,
        type,
        TITLES[(opts.titleOffset + i) % TITLES.length],
        column.id,
        isColumnDone,
        lane,
        position,
        1 + Math.floor(rand() * 4),
        assignee,
        opts.creatorId,
        pick([1, 2, 3, 5, 8, null]),
        blocked,
        blocked ? 'Aguardando acesso ao ambiente do cliente' : null,
        [pick(TAGS), ...(rand() < 0.3 ? [pick(TAGS)] : [])].filter((t, k, a) => a.indexOf(t) === k),
        startedAt,
        completedAt,
        new Date(createdAt),
      ],
    );
    const itemId = rows[0]!.id;

    await client.query(
      `INSERT INTO activity_log (item_id, actor_id, field, old_value, new_value, created_at)
       VALUES ($1, $2, 'created', NULL, $3, $4)`,
      [
        itemId,
        opts.creatorId,
        JSON.stringify({ columnName: columns[0]!.name }),
        new Date(createdAt),
      ],
    );
    for (let k = 0; k <= target; k++) {
      const c = columns[k]!;
      const enteredAt = new Date(times[k]!);
      const leftAt = k < target ? new Date(times[k + 1]!) : null;
      await client.query(
        `INSERT INTO column_transitions (item_id, board_id, column_id, subarea, entered_at, left_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          itemId,
          opts.boardId,
          c.id,
          c.is_split ? (k === target && isColumnDone ? 'done' : 'doing') : null,
          enteredAt,
          leftAt,
        ],
      );
      if (k > 0) {
        await client.query(
          `INSERT INTO activity_log (item_id, actor_id, field, old_value, new_value, created_at)
           VALUES ($1, $2, 'column', $3, $4, $5)`,
          [
            itemId,
            assignee ?? opts.creatorId,
            JSON.stringify({ id: columns[k - 1]!.id, name: columns[k - 1]!.name }),
            JSON.stringify({ id: c.id, name: c.name }),
            enteredAt,
          ],
        );
      }
    }
  }
}

async function addMember(
  client: Client,
  projectId: string,
  orgId: string,
  userId: string,
  role: string,
) {
  await client.query(
    'INSERT INTO project_members (project_id, organization_id, user_id, role) VALUES ($1, $2, $3, $4)',
    [projectId, orgId, userId, role],
  );
}

export async function seed(databaseUrl: string): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    const exists = await pool.query('SELECT 1 FROM organizations WHERE slug = $1', [ORG_SLUG]);
    if (exists.rowCount) {
      console.log(`A organização "${ORG_SLUG}" já existe; seed ignorado.`);
      return;
    }
    const passwordHash = await hashPassword(SEED_PASSWORD);
    await tx(pool, async (client) => {
      const rand = rng(42);
      const ctx: Ctx = { client, rand, pick: (list) => list[Math.floor(rand() * list.length)]! };

      const users: string[] = [];
      for (const p of PEOPLE) {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
           ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
          [p.name, p.email, passwordHash],
        );
        users.push(rows[0]!.id);
      }
      const [ana, bruno, carla, diego, elisa, fabio, gabriela, henrique] = users as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ];

      const org = await client.query<{ id: string }>(
        `INSERT INTO organizations (name, slug) VALUES ('Foton', $1) RETURNING id`,
        [ORG_SLUG],
      );
      const orgId = org.rows[0]!.id;
      for (const [k, u] of users.entries()) {
        await client.query(
          'INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3)',
          [orgId, u, k === 0 ? 'admin' : 'member'],
        );
      }

      // Projeto Kanban: Bruno é admin aqui e apenas leitor no Portal.
      const kb = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, key, description)
         VALUES ($1, 'Kanban', 'KB', 'Produto de gestão de fluxo da equipe') RETURNING id`,
        [orgId],
      );
      const kbId = kb.rows[0]!.id;
      await addMember(client, kbId, orgId, bruno, 'admin');
      for (const u of [carla, diego, elisa, fabio])
        await addMember(client, kbId, orgId, u, 'member');
      await addMember(client, kbId, orgId, gabriela, 'viewer');

      const pt = await client.query<{ id: string }>(
        `INSERT INTO projects (organization_id, name, key, description)
         VALUES ($1, 'Portal do Cliente', 'PT', 'Portal de autoatendimento') RETURNING id`,
        [orgId],
      );
      const ptId = pt.rows[0]!.id;
      await addMember(client, ptId, orgId, henrique, 'admin');
      await addMember(client, ptId, orgId, bruno, 'viewer');
      for (const u of [diego, gabriela]) await addMember(client, ptId, orgId, u, 'member');

      // Quadro principal: coluna "Desenvolvimento" dividida, limites de WIP e raia de urgência.
      const main = await createBoardWithDefaults(client, kbId, 'Desenvolvimento');
      await client.query(
        `UPDATE board_columns SET is_split = true, wip_limit = 4,
                wip_policy = 'No máximo dois itens por pessoa'
          WHERE board_id = $1 AND name = 'Desenvolvimento'`,
        [main.id],
      );
      await client.query(
        `UPDATE board_columns SET wip_limit = 3 WHERE board_id = $1 AND name = 'Teste'`,
        [main.id],
      );
      await client.query(
        `UPDATE board_columns SET wip_limit = 3, wip_hard = true WHERE board_id = $1 AND name = 'Homologação'`,
        [main.id],
      );
      await client.query(
        `INSERT INTO swimlanes (board_id, name, position, kind) VALUES ($1, 'Urgente', 0, 'expedite')`,
        [main.id],
      );
      const support = await createBoardWithDefaults(client, kbId, 'Sustentação');
      const portal = await createBoardWithDefaults(client, ptId, 'Portal');

      const kbMembers = [bruno, carla, diego, elisa, fabio];
      await seedItems(ctx, {
        projectId: kbId,
        boardId: main.id,
        count: 30,
        titleOffset: 0,
        memberIds: kbMembers,
        creatorId: bruno,
      });
      await seedItems(ctx, {
        projectId: kbId,
        boardId: support.id,
        count: 8,
        titleOffset: 7,
        memberIds: kbMembers,
        creatorId: bruno,
      });
      await seedItems(ctx, {
        projectId: ptId,
        boardId: portal.id,
        count: 10,
        titleOffset: 15,
        memberIds: [henrique, diego, gabriela],
        creatorId: henrique,
      });

      await client.query(
        `INSERT INTO audit_log (organization_id, actor_id, action, target_type, target_id)
         VALUES ($1::uuid, $2, 'organization.seeded', 'organization', $1::text)`,
        [orgId, ana],
      );
    });
    console.log(
      `Seed concluído. Usuários: ${PEOPLE.map((p) => p.email).join(', ')} (senha: ${SEED_PASSWORD}).`,
    );
  } finally {
    await pool.end();
  }
}

try {
  await seed(loadConfig().databaseUrl);
} catch (err) {
  console.error(err);
  process.exit(1);
}
