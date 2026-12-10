import { describe, expect, it } from 'vitest';
import {
  auth,
  createBoard,
  createItem,
  createProject,
  getBoard,
  http,
  scaffold,
  setupApp,
} from './helpers';

const ctx = setupApp();

/** Executa SQL esperando que o banco recuse; devolve o erro do Postgres. */
async function rejects(
  sql: string,
  params: unknown[],
): Promise<{ code: string; constraint?: string }> {
  try {
    await ctx.pool.query(sql, params);
  } catch (err) {
    return err as { code: string; constraint?: string };
  }
  throw new Error('o banco aceitou uma operação que deveria recusar');
}

describe('regras de integridade no banco', () => {
  it('cria todo quadro com as oito colunas padrão e a raia padrão', async () => {
    const { admin, board } = await scaffold(ctx);
    const full = await getBoard(ctx, admin, board.id);
    expect(full.columns.map((c) => c.name)).toEqual([
      'Backlog',
      'Priorizado',
      'Análise e Projeto',
      'Desenvolvimento',
      'Teste',
      'Homologação',
      'Implantação',
      'Concluído',
    ]);
    expect(full.columns.map((c) => c.state)).toEqual([
      'todo',
      'todo',
      'in_progress',
      'in_progress',
      'in_progress',
      'in_progress',
      'in_progress',
      'done',
    ]);
    expect(full.swimlanes).toHaveLength(1);
    expect(full.swimlanes[0]!.isDefault).toBe(true);
  });

  it('recusa coluna de outro quadro', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const otherBoard = await getBoard(ctx, admin, other.id);
    const item = await createItem(ctx, admin, board.id);
    const err = await rejects('UPDATE work_items SET column_id = $2 WHERE id = $1', [
      item.id,
      otherBoard.columns[0]!.id,
    ]);
    expect(err.constraint).toBe('work_items_column_id_board_id_fkey');

    const res = await http(ctx)
      .patch(`/api/v1/items/${item.id}/move`)
      .set(auth(admin))
      .send({
        version: item.version,
        columnId: otherBoard.columns[1]!.id,
        swimlaneId: otherBoard.swimlanes[0]!.id,
        index: 0,
      })
      .expect(422);
    expect(res.body.error.code).toBe('invalid_column');
  });

  it('recusa quadro de outro projeto para o item', async () => {
    const { admin, orgId, board } = await scaffold(ctx);
    const otherProject = await createProject(ctx, admin, orgId);
    const otherBoard = await createBoard(ctx, admin, otherProject.id);
    const item = await createItem(ctx, admin, board.id);
    const err = await rejects('UPDATE work_items SET board_id = $2 WHERE id = $1', [
      item.id,
      otherBoard.id,
    ]);
    expect(err.code).toBe('23503');
  });

  it('recusa responsável que não é membro do projeto', async () => {
    const { admin, orgId, board } = await scaffold(ctx);
    const res = await http(ctx)
      .post(`/api/v1/organizations/${orgId}/members`)
      .set(auth(admin))
      .send({ email: admin.email })
      .expect(409);
    expect(res.body.error.code).toBe('already_member');

    const outsider = await http(ctx)
      .post('/api/v1/auth/register')
      .send({ name: 'Fora', email: `fora-${Date.now()}@teste.test`, password: 'senha-segura-123' })
      .expect(201);
    const created = await http(ctx)
      .post(`/api/v1/boards/${board.id}/items`)
      .set(auth(admin))
      .send({ title: 'x', assigneeId: outsider.body.user.id })
      .expect(422);
    expect(created.body.error.code).toBe('assignee_not_member');
  });

  it('recusa subárea "feito" em coluna não dividida', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    const err = await rejects('UPDATE work_items SET is_column_done = true WHERE id = $1', [
      item.id,
    ]);
    expect(err.constraint).toBe('work_items_column_done_requires_split');
  });

  it('recusa vínculo entre projetos, autovínculo e segundo pai', async () => {
    const { admin, orgId, board } = await scaffold(ctx);
    const otherProject = await createProject(ctx, admin, orgId);
    const otherBoard = await createBoard(ctx, admin, otherProject.id);
    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, board.id);
    const c = await createItem(ctx, admin, board.id);
    const foreign = await createItem(ctx, admin, otherBoard.id);
    const insert = `INSERT INTO work_item_links (project_id, source_id, target_id, type, created_by)
                    VALUES ($1, $2, $3, $4, $5)`;

    expect((await rejects(insert, [a.projectId, a.id, foreign.id, 'related', admin.id])).code).toBe(
      '23503',
    );
    expect((await rejects(insert, [a.projectId, a.id, a.id, 'related', admin.id])).code).toBe(
      '23514',
    );

    await ctx.pool.query(insert, [a.projectId, a.id, c.id, 'parent', admin.id]);
    expect((await rejects(insert, [a.projectId, b.id, c.id, 'parent', admin.id])).code).toBe(
      '23505',
    );
  });

  it('título é obrigatório e limitado a 255 caracteres', async () => {
    const { admin, board } = await scaffold(ctx);
    await http(ctx)
      .post(`/api/v1/boards/${board.id}/items`)
      .set(auth(admin))
      .send({ title: '  ' })
      .expect(400);
    await http(ctx)
      .post(`/api/v1/boards/${board.id}/items`)
      .set(auth(admin))
      .send({ title: 'x'.repeat(256) })
      .expect(400);
    const item = await createItem(ctx, admin, board.id);
    const err = await rejects('UPDATE work_items SET title = $2 WHERE id = $1', [
      item.id,
      'x'.repeat(256),
    ]);
    expect(err.code).toBe('23514');
  });

  it('numera itens por projeto, compartilhando a sequência entre quadros', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const second = await createBoard(ctx, admin, project.id);
    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, second.id);
    const c = await createItem(ctx, admin, board.id);
    expect([a.key, b.key, c.key]).toEqual([
      `${project.key}-1`,
      `${project.key}-2`,
      `${project.key}-3`,
    ]);
  });
});
