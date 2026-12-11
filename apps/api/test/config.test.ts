import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  cardColorFor,
  filtersFromParams,
  matchesFilters,
  type Board,
  type CardRule,
  type Me,
  type WorkItem,
  type WorkItemListEntry,
} from '@foton/shared';
import { afterAll, describe, expect, it } from 'vitest';
import {
  addPerson,
  auth,
  createBoard,
  createItem,
  getBoard,
  http,
  refreshCookie,
  registerUser,
  scaffold,
  setupApp,
  type TestUser,
} from './helpers';

const uploadDir = mkdtempSync(join(tmpdir(), 'kanban-config-'));
const ctx = setupApp({ config: { uploadDir } });
afterAll(() => rmSync(uploadDir, { recursive: true, force: true }));

const col = (board: Board, name: string) => board.columns.find((c) => c.name === name)!;
const lane = (board: Board) => board.swimlanes.find((s) => s.isDefault)!;

async function move(user: TestUser, item: WorkItem, board: Board, columnName: string) {
  const res = await http(ctx)
    .patch(`/api/v1/items/${item.id}/move`)
    .set(auth(user))
    .send({
      version: item.version,
      columnId: col(board, columnName).id,
      swimlaneId: lane(board).id,
      index: 0,
    })
    .expect(200);
  return res.body as WorkItem;
}

async function history(user: TestUser, item: WorkItem): Promise<string[]> {
  const res = await http(ctx).get(`/api/v1/items/${item.id}/history`).set(auth(user)).expect(200);
  return res.body.data.map((e: { field: string }) => e.field);
}

describe('pontos de compromisso e de entrega', () => {
  it('quadro novo vem com compromisso em Análise e Projeto e entrega em Concluído', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    expect(b.commitmentColumnId).toBe(col(b, 'Análise e Projeto').id);
    expect(b.deliveryColumnId).toBe(col(b, 'Concluído').id);
    expect(b.settings.card.rules).toEqual([]);
  });

  it('muda os pontos e recusa compromisso depois da entrega ou coluna de outro quadro', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(admin))
      .send({ commitmentColumnId: col(b, 'Priorizado').id })
      .expect(200);
    expect((await getBoard(ctx, admin, board.id)).commitmentColumnId).toBe(col(b, 'Priorizado').id);

    const bad = await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(admin))
      .send({ commitmentColumnId: col(b, 'Concluído').id })
      .expect(422);
    expect(bad.body.error.code).toBe('invalid_flow_points');

    const other = await getBoard(ctx, admin, (await createBoard(ctx, admin, project.id)).id);
    const foreign = await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(admin))
      .send({ deliveryColumnId: other.columns[7]!.id })
      .expect(422);
    expect(foreign.body.error.code).toBe('invalid_column');
  });

  it('registra "compromisso desfeito" quando o item volta ao upstream', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const item = await createItem(ctx, admin, board.id);
    const committed = await move(admin, item, b, 'Desenvolvimento');
    await move(admin, committed, b, 'Priorizado');
    expect(await history(admin, item)).toContain('commitment');
  });
});

describe('colunas', () => {
  it('cria antes da última por padrão e reordena', async () => {
    const { admin, board } = await scaffold(ctx);
    const res = await http(ctx)
      .post(`/api/v1/boards/${board.id}/columns`)
      .set(auth(admin))
      .send({ name: 'Revisão', state: 'in_progress' })
      .expect(201);
    let b = await getBoard(ctx, admin, board.id);
    expect(b.columns.map((c) => c.name).slice(-2)).toEqual(['Revisão', 'Concluído']);
    expect(b.columns.map((c) => c.position)).toEqual(b.columns.map((_, i) => i + 1));

    const ids = b.columns.map((c) => c.id);
    const reordered = [ids[1]!, ids[0]!, ...ids.slice(2)];
    await http(ctx)
      .put(`/api/v1/boards/${board.id}/columns/order`)
      .set(auth(admin))
      .send({ ids: reordered })
      .expect(204);
    b = await getBoard(ctx, admin, board.id);
    expect(b.columns.map((c) => c.id)).toEqual(reordered);
    expect(res.body.name).toBe('Revisão');
  });

  it('recusa ordem que põe a entrega antes do compromisso, sem aplicar nada', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const ids = b.columns.map((c) => c.id);
    const delivery = ids.pop()!;
    const res = await http(ctx)
      .put(`/api/v1/boards/${board.id}/columns/order`)
      .set(auth(admin))
      .send({ ids: [delivery, ...ids] })
      .expect(422);
    expect(res.body.error.code).toBe('invalid_flow_points');
    expect((await getBoard(ctx, admin, board.id)).columns.map((c) => c.id)).toEqual(
      b.columns.map((c) => c.id),
    );
  });

  it('bloqueio rígido exige limite, e tirar o limite desliga o bloqueio', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const dev = col(b, 'Desenvolvimento');
    const bad = await http(ctx)
      .patch(`/api/v1/columns/${dev.id}`)
      .set(auth(admin))
      .send({ wipHard: true })
      .expect(422);
    expect(bad.body.error.code).toBe('wip_hard_requires_limit');
    await http(ctx)
      .patch(`/api/v1/columns/${dev.id}`)
      .set(auth(admin))
      .send({ wipLimit: 2, wipHard: true, wipPolicy: 'Puxar só com par' })
      .expect(200);
    const cleared = await http(ctx)
      .patch(`/api/v1/columns/${dev.id}`)
      .set(auth(admin))
      .send({ wipLimit: null })
      .expect(200);
    expect(cleared.body).toMatchObject({
      wipLimit: null,
      wipHard: false,
      wipPolicy: 'Puxar só com par',
    });
  });

  it('desligar a divisão devolve os itens para "fazendo" e reabre as passagens', async () => {
    const { admin, board } = await scaffold(ctx);
    let b = await getBoard(ctx, admin, board.id);
    const test = col(b, 'Teste');
    await http(ctx).patch(`/api/v1/columns/${test.id}`).set(auth(admin)).send({ isSplit: true });
    b = await getBoard(ctx, admin, board.id);
    const item = await createItem(ctx, admin, board.id);
    await http(ctx)
      .patch(`/api/v1/items/${item.id}/move`)
      .set(auth(admin))
      .send({
        version: item.version,
        columnId: test.id,
        swimlaneId: lane(b).id,
        isColumnDone: true,
        index: 0,
      })
      .expect(200);

    await http(ctx)
      .patch(`/api/v1/columns/${test.id}`)
      .set(auth(admin))
      .send({ isSplit: false })
      .expect(200);
    b = await getBoard(ctx, admin, board.id);
    expect(b.items.find((i) => i.id === item.id)!.isColumnDone).toBe(false);
    const { rows } = await ctx.pool.query<{ subarea: string | null }>(
      'SELECT subarea FROM column_transitions WHERE item_id = $1 AND left_at IS NULL',
      [item.id],
    );
    expect(rows).toEqual([{ subarea: null }]);
  });

  it('excluir coluna com itens exige destino, move os itens e preserva as passagens', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const test = col(b, 'Teste');
    const item = await move(admin, await createItem(ctx, admin, board.id), b, 'Teste');

    const refused = await http(ctx)
      .delete(`/api/v1/columns/${test.id}`)
      .set(auth(admin))
      .expect(422);
    expect(refused.body.error).toMatchObject({ code: 'column_not_empty', details: { count: 1 } });

    const target = col(b, 'Homologação');
    await http(ctx)
      .delete(`/api/v1/columns/${test.id}?moveTo=${target.id}`)
      .set(auth(admin))
      .expect(204);
    const after = await getBoard(ctx, admin, board.id);
    expect(after.columns.map((c) => c.name)).not.toContain('Teste');
    expect(after.columns.map((c) => c.position)).toEqual(after.columns.map((_, i) => i + 1));
    expect(after.items.find((i) => i.id === item.id)!.columnId).toBe(target.id);
    const { rows } = await ctx.pool.query(
      'SELECT 1 FROM column_transitions WHERE item_id = $1 AND column_id = $2',
      [item.id, test.id],
    );
    expect(rows).toHaveLength(1);
  });

  it('não exclui a coluna que é ponto de compromisso', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const res = await http(ctx)
      .delete(`/api/v1/columns/${b.commitmentColumnId}`)
      .set(auth(admin))
      .expect(422);
    expect(res.body.error.code).toBe('flow_point_column');
  });
});

describe('raias', () => {
  it('urgência entra no topo, padrão troca e excluir leva os itens para a padrão', async () => {
    const { admin, board } = await scaffold(ctx);
    const created = await http(ctx)
      .post(`/api/v1/boards/${board.id}/swimlanes`)
      .set(auth(admin))
      .send({ name: 'Urgente', kind: 'expedite' })
      .expect(201);
    let b = await getBoard(ctx, admin, board.id);
    expect(b.swimlanes[0]!.id).toBe(created.body.id);

    const refused = await http(ctx)
      .delete(`/api/v1/swimlanes/${lane(b).id}`)
      .set(auth(admin))
      .expect(422);
    expect(refused.body.error.code).toBe('default_swimlane');

    const item = await createItem(ctx, admin, board.id, { swimlaneId: created.body.id });
    await http(ctx).delete(`/api/v1/swimlanes/${created.body.id}`).set(auth(admin)).expect(204);
    b = await getBoard(ctx, admin, board.id);
    expect(b.swimlanes).toHaveLength(1);
    expect(b.items.find((i) => i.id === item.id)!.swimlaneId).toBe(lane(b).id);

    const extra = await http(ctx)
      .post(`/api/v1/boards/${board.id}/swimlanes`)
      .set(auth(admin))
      .send({ name: 'Outra' })
      .expect(201);
    await http(ctx)
      .patch(`/api/v1/swimlanes/${extra.body.id}`)
      .set(auth(admin))
      .send({ isDefault: true })
      .expect(200);
    b = await getBoard(ctx, admin, board.id);
    expect(b.swimlanes.filter((s) => s.isDefault).map((s) => s.id)).toEqual([extra.body.id]);
  });
});

describe('configuração dos cartões e permissões', () => {
  it('guarda regras de estilo e recusa cor fora da paleta', async () => {
    const { admin, board } = await scaffold(ctx);
    const rule: CardRule = {
      id: randomUUID(),
      name: 'Bugs urgentes',
      color: 'red',
      enabled: true,
      conditions: [
        { field: 'type', op: 'eq', value: 'bug' },
        { field: 'priority', op: 'eq', value: '1' },
      ],
    };
    await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(admin))
      .send({
        settings: {
          card: { rules: [rule], fields: { estimate: false }, tagColors: { ux: 'violet' } },
        },
      })
      .expect(200);
    const b = await getBoard(ctx, admin, board.id);
    expect(b.settings.card.rules).toEqual([rule]);
    expect(b.settings.card.fields.estimate).toBe(false);

    await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(admin))
      .send({ settings: { card: { tagColors: { ux: '#ff0000' } } } })
      .expect(400);
  });

  it('só admin do projeto configura colunas, raias e cartões', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id, 'member');
    const b = await getBoard(ctx, admin, board.id);
    await http(ctx)
      .post(`/api/v1/boards/${board.id}/columns`)
      .set(auth(member))
      .send({ name: 'X' })
      .expect(403);
    await http(ctx)
      .patch(`/api/v1/columns/${b.columns[0]!.id}`)
      .set(auth(member))
      .send({ name: 'Y' })
      .expect(403);
    await http(ctx)
      .delete(`/api/v1/swimlanes/${lane(b).id}`)
      .set(auth(member))
      .expect(403);
    await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(member))
      .send({ settings: {} })
      .expect(403);
    const stranger = await registerUser(ctx);
    await http(ctx)
      .patch(`/api/v1/columns/${b.columns[0]!.id}`)
      .set(auth(stranger))
      .send({ name: 'Y' })
      .expect(404);
  });
});

describe('descarte de opções', () => {
  it('descarta do upstream, some do quadro, aparece na lista e volta ao restaurar', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id, { title: 'Ideia que não vingou' });
    const res = await http(ctx)
      .post(`/api/v1/items/${item.id}/discard`)
      .set(auth(admin))
      .send({ version: item.version, reason: 'Cliente desistiu' })
      .expect(200);
    expect(res.body.discardReason).toBe('Cliente desistiu');
    expect((await getBoard(ctx, admin, board.id)).items.map((i) => i.id)).not.toContain(item.id);

    const list = await http(ctx)
      .get(`/api/v1/projects/${project.id}/items?status=discarded`)
      .set(auth(admin))
      .expect(200);
    expect(list.body.data.map((i: WorkItemListEntry) => i.id)).toEqual([item.id]);

    const moved = await http(ctx)
      .patch(`/api/v1/items/${item.id}/move`)
      .set(auth(admin))
      .send({
        version: res.body.version,
        columnId: item.columnId,
        swimlaneId: item.swimlaneId,
        index: 0,
      })
      .expect(422);
    expect(moved.body.error.code).toBe('item_discarded');

    const back = await http(ctx)
      .post(`/api/v1/items/${item.id}/undiscard`)
      .set(auth(admin))
      .send({ version: res.body.version })
      .expect(200);
    const b = await getBoard(ctx, admin, board.id);
    expect(back.body.discardedAt).toBeNull();
    expect(back.body.columnId).toBe(b.columns[0]!.id);
    expect(b.items.map((i) => i.id)).toContain(item.id);
    expect(await history(admin, item)).toEqual(expect.arrayContaining(['discarded']));
  });

  it('recusa descartar trabalho do downstream', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const item = await move(admin, await createItem(ctx, admin, board.id), b, 'Desenvolvimento');
    const res = await http(ctx)
      .post(`/api/v1/items/${item.id}/discard`)
      .set(auth(admin))
      .send({ version: item.version, reason: 'Tanto faz' })
      .expect(422);
    expect(res.body.error.code).toBe('not_upstream');
  });

  it('itens descartados não contam no limite de WIP', async () => {
    const { admin, board } = await scaffold(ctx);
    const b = await getBoard(ctx, admin, board.id);
    const backlog = b.columns[0]!;
    const first = await createItem(ctx, admin, board.id);
    await http(ctx)
      .post(`/api/v1/items/${first.id}/discard`)
      .set(auth(admin))
      .send({ version: first.version, reason: 'Duplicada' })
      .expect(200);
    await http(ctx)
      .patch(`/api/v1/columns/${backlog.id}`)
      .set(auth(admin))
      .send({ wipLimit: 1, wipHard: true })
      .expect(200);
    await createItem(ctx, admin, board.id);
  });
});

describe('lista de itens do projeto', () => {
  it('filtra por texto, tipo, responsável, bloqueio e pagina pelo número', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const bug = await createItem(ctx, admin, board.id, {
      title: 'Falha no login',
      type: 'bug',
      assigneeId: admin.id,
    });
    await createItem(ctx, admin, other.id, { title: 'Tela de busca 50% pronta', tags: ['UX'] });
    for (let i = 0; i < 3; i++)
      await createItem(ctx, admin, board.id, { title: `Tarefa ${i}`, type: 'task' });

    const get = async (query: string) =>
      (
        await http(ctx)
          .get(`/api/v1/projects/${project.id}/items?${query}`)
          .set(auth(admin))
          .expect(200)
      ).body as { data: WorkItemListEntry[]; nextCursor: number | null };

    expect((await get('q=login')).data.map((i) => i.id)).toEqual([bug.id]);
    expect((await get(`q=${bug.key}`)).data.map((i) => i.id)).toEqual([bug.id]);
    expect((await get('q=50%25')).data.map((i) => i.title)).toEqual(['Tela de busca 50% pronta']);
    expect((await get('type=bug,epic')).data.map((i) => i.id)).toEqual([bug.id]);
    expect((await get(`assignee=${admin.id}`)).data.map((i) => i.id)).toEqual([bug.id]);
    expect((await get('assignee=none')).data).toHaveLength(4);
    expect((await get('tag=ux')).data[0]!.boardName).toBe('Quadro');
    expect((await get(`boardId=${other.id}`)).data).toHaveLength(1);

    const page1 = await get('limit=2');
    expect(page1.data).toHaveLength(2);
    expect(page1.data[0]!.number).toBeGreaterThan(page1.data[1]!.number);
    const page2 = await get(`limit=2&cursor=${page1.nextCursor}`);
    expect(page2.data[0]!.number).toBeLessThan(page1.data[1]!.number);
    expect(page1.data[0]!.columnName).toBe('Backlog');
  });

  it('não lista itens de projeto alheio', async () => {
    const { project } = await scaffold(ctx);
    const stranger = await registerUser(ctx);
    await http(ctx).get(`/api/v1/projects/${project.id}/items`).set(auth(stranger)).expect(404);
  });
});

describe('minha conta', () => {
  const me = async (user: TestUser): Promise<Me> =>
    (await http(ctx).get('/api/v1/auth/me').set(auth(user)).expect(200)).body;

  it('altera nome e preferências', async () => {
    const user = await registerUser(ctx);
    await http(ctx)
      .patch('/api/v1/me')
      .set(auth(user))
      .send({ name: 'Nome Novo', preferences: { theme: 'escuro' } })
      .expect(200);
    await http(ctx)
      .patch('/api/v1/me')
      .set(auth(user))
      .send({ preferences: { sidebarCollapsed: true } });
    const current = await me(user);
    expect(current.name).toBe('Nome Novo');
    expect(current.preferences).toEqual({ theme: 'escuro', sidebarCollapsed: true });
  });

  it('troca a senha só com a atual e encerra as outras sessões', async () => {
    const user = await registerUser(ctx);
    const login = await http(ctx)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'senha-segura-123' })
      .expect(200);
    const otherDevice = refreshCookie(login);

    const wrong = await http(ctx)
      .post('/api/v1/me/password')
      .set(auth(user))
      .send({ currentPassword: 'errada', newPassword: 'nova-senha-456' })
      .expect(422);
    expect(wrong.body.error.code).toBe('wrong_password');

    await http(ctx)
      .post('/api/v1/me/password')
      .set(auth(user))
      .set('Cookie', user.cookie)
      .send({ currentPassword: 'senha-segura-123', newPassword: 'nova-senha-456' })
      .expect(204);
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', otherDevice).expect(401);
    await http(ctx).post('/api/v1/auth/refresh').set('Cookie', user.cookie).expect(200);
    await http(ctx)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'nova-senha-456' })
      .expect(200);
  });

  it('envia a foto, serve publicamente e recusa arquivo que não é imagem', async () => {
    const user = await registerUser(ctx);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const res = await http(ctx)
      .post('/api/v1/me/avatar')
      .set(auth(user))
      .attach('file', png, { filename: 'eu.png', contentType: 'image/png' })
      .expect(200);
    expect(res.body.avatarUrl).toMatch(/^\/api\/v1\/avatars\/[0-9a-f-]{36}\.png$/);
    const served = await http(ctx).get(res.body.avatarUrl).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['x-content-type-options']).toBe('nosniff');

    const fake = await http(ctx)
      .post('/api/v1/me/avatar')
      .set(auth(user))
      .attach('file', Buffer.from('<script>alert(1)</script>'), {
        filename: 'x.png',
        contentType: 'image/png',
      })
      .expect(415);
    expect(fake.body.error.code).toBe('unsupported_file_type');

    await http(ctx).delete('/api/v1/me/avatar').set(auth(user)).expect(200);
    await http(ctx).get(res.body.avatarUrl).expect(404);
    expect((await me(user)).avatarUrl).toBeNull();
  });
});

describe('regras e filtros compartilhados', () => {
  const item = {
    id: 'x',
    key: 'KB-7',
    number: 7,
    title: 'Corrigir login',
    type: 'bug',
    priority: 1,
    assignee: null,
    tags: ['Segurança', 'web'],
    blocked: false,
    estimate: 3,
    columnEnteredAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
  } as unknown as WorkItem;

  it('aplica a primeira regra ativa que casa todas as condições', () => {
    const rules: CardRule[] = [
      {
        id: '1',
        name: 'Desligada',
        color: 'gray',
        enabled: false,
        conditions: [{ field: 'type', op: 'eq', value: 'bug' }],
      },
      {
        id: '2',
        name: 'Sem dono',
        color: 'amber',
        enabled: true,
        conditions: [
          { field: 'assignee', op: 'empty', value: '' },
          { field: 'estimate', op: 'gt', value: '2' },
        ],
      },
      {
        id: '3',
        name: 'Bug',
        color: 'red',
        enabled: true,
        conditions: [{ field: 'type', op: 'eq', value: 'bug' }],
      },
    ];
    expect(cardColorFor(item, rules)).toBe('amber');
    expect(cardColorFor(item, [rules[2]!])).toBe('red');
    expect(
      cardColorFor(item, [
        { ...rules[2]!, conditions: [{ field: 'tag', op: 'neq', value: 'web' }] },
      ]),
    ).toBeNull();
    expect(
      cardColorFor(item, [
        { ...rules[2]!, conditions: [{ field: 'staleDays', op: 'gt', value: '5' }] },
      ]),
    ).toBe('red');
  });

  it('lê filtros da URL ignorando valores inválidos e filtra o item', () => {
    const f = filtersFromParams(
      new URLSearchParams('type=bug,xyz&priority=1&tag=segurança&staleDays=5'),
    );
    expect(f).toEqual({ priority: [1], tag: ['segurança'], staleDays: 5 });
    expect(matchesFilters(item, f)).toBe(true);
    expect(matchesFilters(item, { q: 'kb-7' })).toBe(true);
    expect(matchesFilters(item, { assignee: ['none'], blocked: 'yes' })).toBe(false);
  });
});
