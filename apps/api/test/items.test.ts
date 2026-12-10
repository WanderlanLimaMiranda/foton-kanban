import type { Board, WorkItem } from '@foton/shared';
import { describe, expect, it } from 'vitest';
import { auth, createItem, getBoard, http, scaffold, setupApp, type TestUser } from './helpers';

const ctx = setupApp();

function move(user: TestUser, item: WorkItem, body: Record<string, unknown>) {
  return http(ctx)
    .patch(`/api/v1/items/${item.id}/move`)
    .set(auth(user))
    .send({
      version: item.version,
      columnId: item.columnId,
      swimlaneId: item.swimlaneId,
      index: 0,
      ...body,
    });
}

const column = (board: Board, name: string) => board.columns.find((c) => c.name === name)!;
const cellTitles = (board: Board, columnId: string) =>
  board.items.filter((i) => i.columnId === columnId).map((i) => i.title);

async function transitions(itemId: string) {
  const { rows } = await ctx.pool.query<{
    column_id: string;
    left_at: Date | null;
    subarea: string | null;
  }>('SELECT column_id, left_at, subarea FROM column_transitions WHERE item_id = $1 ORDER BY id', [
    itemId,
  ]);
  return rows;
}

describe('criação e edição de itens', () => {
  it('cria na primeira coluna e raia padrão, com transição aberta e histórico', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    const item = await createItem(ctx, admin, board.id, { title: 'Primeiro', tags: ['ux'] });
    expect(item.columnId).toBe(full.columns[0]!.id);
    expect(item.swimlaneId).toBe(full.swimlanes[0]!.id);
    expect(item.startedAt).toBeNull();
    expect(item.version).toBe(1);
    const t = await transitions(item.id);
    expect(t).toHaveLength(1);
    expect(t[0]!.left_at).toBeNull();
  });

  it('edita campos, sobe a versão e grava uma linha de histórico por campo', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    const res = await http(ctx)
      .patch(`/api/v1/items/${item.id}`)
      .set(auth(admin))
      .send({
        version: 1,
        title: 'Novo título',
        priority: 1,
        blocked: true,
        blockedReason: 'Aguardando API',
      })
      .expect(200);
    expect(res.body).toMatchObject({
      title: 'Novo título',
      priority: 1,
      blocked: true,
      version: 2,
    });
    const { rows } = await ctx.pool.query<{ field: string }>(
      `SELECT field FROM activity_log WHERE item_id = $1 AND field <> 'created' ORDER BY field`,
      [item.id],
    );
    expect(rows.map((r) => r.field)).toEqual(['blocked', 'blocked_reason', 'priority', 'title']);

    const unblocked = await http(ctx)
      .patch(`/api/v1/items/${item.id}`)
      .set(auth(admin))
      .send({ version: 2, blocked: false })
      .expect(200);
    expect(unblocked.body.blockedReason).toBeNull();
  });

  it('exclusão é lógica e o item pode ser restaurado', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    await http(ctx).delete(`/api/v1/items/${item.id}`).set(auth(admin)).expect(204);
    expect((await getBoard(ctx, admin, board.id)).items).toHaveLength(0);
    const deleted = await http(ctx).get(`/api/v1/items/${item.id}`).set(auth(admin)).expect(200);
    expect(deleted.body.deletedAt).not.toBeNull();

    await http(ctx).post(`/api/v1/items/${item.id}/restore`).set(auth(admin)).expect(200);
    expect((await getBoard(ctx, admin, board.id)).items).toHaveLength(1);
    const t = await transitions(item.id);
    expect(t.filter((r) => r.left_at === null)).toHaveLength(1);
  });
});

describe('movimentação', () => {
  it('move entre colunas, grava transições e preenche início e conclusão', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    const item = await createItem(ctx, admin, board.id);

    const dev = await move(admin, item, { columnId: column(full, 'Desenvolvimento').id }).expect(
      200,
    );
    expect(dev.body.startedAt).not.toBeNull();
    expect(dev.body.completedAt).toBeNull();
    expect(dev.body.version).toBe(2);

    const done = await move(admin, dev.body, { columnId: column(full, 'Concluído').id }).expect(
      200,
    );
    expect(done.body.completedAt).not.toBeNull();
    expect(done.body.startedAt).toBe(dev.body.startedAt);

    const t = await transitions(item.id);
    expect(t.map((r) => r.column_id)).toEqual([
      column(full, 'Backlog').id,
      column(full, 'Desenvolvimento').id,
      column(full, 'Concluído').id,
    ]);
    expect(t.slice(0, 2).every((r) => r.left_at !== null)).toBe(true);
    expect(t[2]!.left_at).toBeNull();

    const { rows } = await ctx.pool.query(
      `SELECT new_value FROM activity_log WHERE item_id = $1 AND field = 'column' ORDER BY id`,
      [item.id],
    );
    expect(rows.map((r) => r.new_value.name)).toEqual(['Desenvolvimento', 'Concluído']);
  });

  it('a ordem definida ao arrastar persiste ao recarregar', async () => {
    const { admin, board } = await scaffold(ctx);
    const a = await createItem(ctx, admin, board.id, { title: 'A' });
    await createItem(ctx, admin, board.id, { title: 'B' });
    const c = await createItem(ctx, admin, board.id, { title: 'C' });

    await move(admin, c, { index: 0 }).expect(200);
    let full = await getBoard(ctx, admin, board.id);
    expect(cellTitles(full, a.columnId)).toEqual(['C', 'A', 'B']);

    const freshA = full.items.find((i) => i.id === a.id)!;
    await move(admin, freshA, { index: 2 }).expect(200);
    full = await getBoard(ctx, admin, board.id);
    expect(cellTitles(full, a.columnId)).toEqual(['C', 'B', 'A']);
  });

  it('rebalanceia a célula quando o intervalo entre posições acaba', async () => {
    const { admin, board } = await scaffold(ctx);
    const a = await createItem(ctx, admin, board.id, { title: 'A' });
    const b = await createItem(ctx, admin, board.id, { title: 'B' });
    const c = await createItem(ctx, admin, board.id, { title: 'C' });
    await ctx.pool.query('UPDATE work_items SET position = 1 WHERE id = $1', [a.id]);
    await ctx.pool.query('UPDATE work_items SET position = 1.0000000001 WHERE id = $1', [b.id]);

    await move(admin, c, { index: 1 }).expect(200);
    const full = await getBoard(ctx, admin, board.id);
    expect(cellTitles(full, a.columnId)).toEqual(['A', 'C', 'B']);
    const positions = full.items.map((i) => i.position);
    expect(positions).toEqual([1024, 2048, 3072]);
  });

  it('responde 409 com a versão atual quando o item mudou', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    await http(ctx)
      .patch(`/api/v1/items/${item.id}`)
      .set(auth(admin))
      .send({ version: 1, title: 'Editado por outra pessoa' })
      .expect(200);

    const stale = await move(admin, item, { index: 0 }).expect(409);
    expect(stale.body.error.code).toBe('version_conflict');
    expect(stale.body.error.details.current).toMatchObject({
      title: 'Editado por outra pessoa',
      version: 2,
    });

    const edit = await http(ctx)
      .patch(`/api/v1/items/${item.id}`)
      .set(auth(admin))
      .send({ version: 1, title: 'Edição perdida' })
      .expect(409);
    expect(edit.body.error.details.current.title).toBe('Editado por outra pessoa');
  });

  it('limite de WIP flexível permite exceder e registra o excesso', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    const dev = column(full, 'Desenvolvimento');
    await ctx.pool.query('UPDATE board_columns SET wip_limit = 1 WHERE id = $1', [dev.id]);

    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, board.id);
    await move(admin, a, { columnId: dev.id }).expect(200);
    await move(admin, b, { columnId: dev.id }).expect(200);

    const { rows } = await ctx.pool.query(
      `SELECT new_value FROM activity_log WHERE item_id = $1 AND field = 'wip_exceeded'`,
      [b.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].new_value).toMatchObject({ columnId: dev.id, limit: 1, count: 2 });
    const noExcess = await ctx.pool.query(
      `SELECT 1 FROM activity_log WHERE item_id = $1 AND field = 'wip_exceeded'`,
      [a.id],
    );
    expect(noExcess.rowCount).toBe(0);
  });

  it('limite de WIP rígido recusa a entrada com 422', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    const test = column(full, 'Teste');
    await ctx.pool.query('UPDATE board_columns SET wip_limit = 1, wip_hard = true WHERE id = $1', [
      test.id,
    ]);

    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, board.id);
    await move(admin, a, { columnId: test.id }).expect(200);
    const res = await move(admin, b, { columnId: test.id }).expect(422);
    expect(res.body.error.code).toBe('wip_limit_reached');

    // Reordenar dentro da própria coluna cheia continua permitido.
    const inside = (await getBoard(ctx, admin, board.id)).items.find((i) => i.id === a.id)!;
    await move(admin, inside, { columnId: test.id, index: 0 }).expect(200);
  });

  it('coluna dividida: mover para "feito" grava transição de subárea', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    const dev = column(full, 'Desenvolvimento');
    await ctx.pool.query('UPDATE board_columns SET is_split = true WHERE id = $1', [dev.id]);

    const item = await createItem(ctx, admin, board.id);
    const doing = await move(admin, item, { columnId: dev.id }).expect(200);
    const doneRes = await move(admin, doing.body, { columnId: dev.id, isColumnDone: true }).expect(
      200,
    );
    expect(doneRes.body.isColumnDone).toBe(true);
    const t = await transitions(item.id);
    expect(t.map((r) => r.subarea)).toEqual([null, 'doing', 'done']);

    const backlog = column(full, 'Backlog');
    const notSplit = await move(admin, doneRes.body, {
      columnId: backlog.id,
      isColumnDone: true,
    }).expect(422);
    expect(notSplit.body.error.code).toBe('column_not_split');
  });

  it('raia de outro quadro é recusada', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    const res = await move(admin, item, {
      swimlaneId: '00000000-0000-4000-8000-000000000000',
    }).expect(422);
    expect(res.body.error.code).toBe('invalid_swimlane');
  });
});
