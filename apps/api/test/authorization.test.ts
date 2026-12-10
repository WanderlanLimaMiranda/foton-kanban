import { describe, expect, it } from 'vitest';
import {
  addPerson,
  auth,
  createBoard,
  createItem,
  createOrg,
  createProject,
  http,
  registerUser,
  scaffold,
  setupApp,
} from './helpers';

const ctx = setupApp();

describe('autorização por papel no projeto', () => {
  it('a mesma pessoa tem papéis diferentes em dois projetos', async () => {
    const { admin, orgId, project: a, board: boardA } = await scaffold(ctx);
    const b = await createProject(ctx, admin, orgId);
    const boardB = await createBoard(ctx, admin, b.id);

    const person = await addPerson(ctx, admin, orgId, a.id, 'admin');
    await http(ctx)
      .post(`/api/v1/projects/${b.id}/members`)
      .set(auth(admin))
      .send({ userId: person.id, role: 'viewer' })
      .expect(201);

    // Admin no projeto A: configura e escreve.
    await http(ctx)
      .post(`/api/v1/projects/${a.id}/boards`)
      .set(auth(person))
      .send({ name: 'Outro' })
      .expect(201);
    const item = await createItem(ctx, person, boardA.id);
    expect(item.key).toBe(`${a.key}-1`);

    // Viewer no projeto B: lê, mas não escreve nem configura.
    const board = await http(ctx).get(`/api/v1/boards/${boardB.id}`).set(auth(person)).expect(200);
    expect(board.body.myRole).toBe('viewer');
    await http(ctx)
      .post(`/api/v1/boards/${boardB.id}/items`)
      .set(auth(person))
      .send({ title: 'x' })
      .expect(403);
    await http(ctx)
      .post(`/api/v1/projects/${b.id}/boards`)
      .set(auth(person))
      .send({ name: 'x' })
      .expect(403);
    const itemB = await createItem(ctx, admin, boardB.id);
    await http(ctx)
      .patch(`/api/v1/items/${itemB.id}`)
      .set(auth(person))
      .send({ version: itemB.version, title: 'Alterado' })
      .expect(403);
  });

  it('member escreve itens, mas não configura o projeto', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id, 'member');
    const item = await createItem(ctx, member, board.id);
    await http(ctx)
      .patch(`/api/v1/items/${item.id}`)
      .set(auth(member))
      .send({ version: item.version, priority: 1 })
      .expect(200);
    await http(ctx)
      .patch(`/api/v1/boards/${board.id}`)
      .set(auth(member))
      .send({ name: 'x' })
      .expect(403);
    await http(ctx)
      .patch(`/api/v1/projects/${project.id}`)
      .set(auth(member))
      .send({ name: 'x' })
      .expect(403);
  });

  it('componente fora da equipe não vê o projeto (404)', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const outsider = await addPerson(ctx, admin, orgId);
    await http(ctx).get(`/api/v1/projects/${project.id}`).set(auth(outsider)).expect(404);
    await http(ctx).get(`/api/v1/boards/${board.id}`).set(auth(outsider)).expect(404);
    const list = await http(ctx)
      .get(`/api/v1/organizations/${orgId}/projects`)
      .set(auth(outsider))
      .expect(200);
    expect(list.body.data).toEqual([]);
  });

  it('admin da organização administra todos os projetos dela', async () => {
    const { admin, orgId } = await scaffold(ctx);
    const orgAdmin = await addPerson(ctx, admin, orgId);
    await http(ctx)
      .patch(`/api/v1/organizations/${orgId}/members/${orgAdmin.id}`)
      .set(auth(admin))
      .send({ role: 'admin' })
      .expect(200);
    const list = await http(ctx)
      .get(`/api/v1/organizations/${orgId}/projects`)
      .set(auth(orgAdmin))
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].myRole).toBe('admin');
    await http(ctx)
      .post(`/api/v1/projects/${list.body.data[0].id}/boards`)
      .set(auth(orgAdmin))
      .send({ name: 'Novo' })
      .expect(201);
  });

  it('só admin da organização cria projetos', async () => {
    const { admin, orgId } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId);
    await http(ctx)
      .post(`/api/v1/organizations/${orgId}/projects`)
      .set(auth(member))
      .send({ name: 'Projeto', key: 'XY' })
      .expect(403);
  });

  it('nenhuma consulta atravessa organizações', async () => {
    const { project, board, orgId } = await scaffold(ctx);
    const stranger = await registerUser(ctx);
    await createOrg(ctx, stranger);
    await http(ctx).get(`/api/v1/organizations/${orgId}`).set(auth(stranger)).expect(404);
    await http(ctx).get(`/api/v1/projects/${project.id}`).set(auth(stranger)).expect(404);
    await http(ctx).get(`/api/v1/boards/${board.id}`).set(auth(stranger)).expect(404);
    await http(ctx)
      .post(`/api/v1/boards/${board.id}/items`)
      .set(auth(stranger))
      .send({ title: 'x' })
      .expect(404);
  });

  it('não deixa organização nem projeto sem admin', async () => {
    const { admin, orgId, project } = await scaffold(ctx);
    const res = await http(ctx)
      .patch(`/api/v1/organizations/${orgId}/members/${admin.id}`)
      .set(auth(admin))
      .send({ role: 'member' })
      .expect(409);
    expect(res.body.error.code).toBe('last_admin');
    await http(ctx)
      .delete(`/api/v1/projects/${project.id}/members/${admin.id}`)
      .set(auth(admin))
      .expect(409);
  });

  it('IDs malformados viram 404', async () => {
    const user = await registerUser(ctx);
    await http(ctx).get('/api/v1/boards/nao-e-uuid').set(auth(user)).expect(404);
  });
});

describe('equipe do projeto', () => {
  it('só componentes da organização entram no projeto', async () => {
    const { admin, project } = await scaffold(ctx);
    const stranger = await registerUser(ctx);
    const res = await http(ctx)
      .post(`/api/v1/projects/${project.id}/members`)
      .set(auth(admin))
      .send({ userId: stranger.id, role: 'member' })
      .expect(422);
    expect(res.body.error.code).toBe('not_org_member');
  });

  it('adicionar componente por e-mail inexistente devolve 404 explicativo', async () => {
    const { admin, orgId } = await scaffold(ctx);
    const res = await http(ctx)
      .post(`/api/v1/organizations/${orgId}/members`)
      .set(auth(admin))
      .send({ email: 'ninguem@teste.test' })
      .expect(404);
    expect(res.body.error.code).toBe('user_not_found');
  });

  it('remover da equipe tira a pessoa de responsável e registra no histórico', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id);
    const item = await createItem(ctx, admin, board.id, { assigneeId: member.id });
    expect(item.assignee?.id).toBe(member.id);

    await http(ctx)
      .delete(`/api/v1/projects/${project.id}/members/${member.id}`)
      .set(auth(admin))
      .expect(204);
    const after = await http(ctx).get(`/api/v1/items/${item.id}`).set(auth(admin)).expect(200);
    expect(after.body.assignee).toBeNull();
    expect(after.body.version).toBe(item.version + 1);
    const log = await ctx.pool.query(
      `SELECT field FROM activity_log WHERE item_id = $1 AND field = 'assignee'`,
      [item.id],
    );
    expect(log.rowCount).toBe(1);
  });

  it('sair da organização tira a pessoa de todos os projetos dela', async () => {
    const { admin, orgId, project } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id);
    await http(ctx)
      .delete(`/api/v1/organizations/${orgId}/members/${member.id}`)
      .set(auth(admin))
      .expect(204);
    const { rowCount } = await ctx.pool.query('SELECT 1 FROM project_members WHERE user_id = $1', [
      member.id,
    ]);
    expect(rowCount).toBe(0);
    await http(ctx).get(`/api/v1/projects/${project.id}`).set(auth(member)).expect(404);
  });

  it('ações administrativas vão para a auditoria', async () => {
    const { admin, orgId, project } = await scaffold(ctx);
    await addPerson(ctx, admin, orgId, project.id);
    const { rows } = await ctx.pool.query<{ action: string }>(
      'SELECT action FROM audit_log WHERE organization_id = $1 ORDER BY id',
      [orgId],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'organization.created',
      'project.created',
      'board.created',
      'organization.member_added',
      'project.member_added',
    ]);
  });
});

describe('invariante de "ao menos um admin" sob concorrência', () => {
  it('dois admins rebaixando um ao outro ao mesmo tempo: só um consegue', async () => {
    const { admin, orgId } = await scaffold(ctx);
    const other = await addPerson(ctx, admin, orgId);
    await http(ctx)
      .patch(`/api/v1/organizations/${orgId}/members/${other.id}`)
      .set(auth(admin))
      .send({ role: 'admin' })
      .expect(200);

    const [a, b] = await Promise.all([
      http(ctx)
        .patch(`/api/v1/organizations/${orgId}/members/${other.id}`)
        .set(auth(admin))
        .send({ role: 'member' }),
      http(ctx)
        .patch(`/api/v1/organizations/${orgId}/members/${admin.id}`)
        .set(auth(other))
        .send({ role: 'member' }),
    ]);
    // O perdedor recebe 409 (último admin) ou 403 (já foi rebaixado): os dois são recusas corretas.
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);
    const { rows } = await ctx.pool.query(
      `SELECT count(*)::int AS admins FROM memberships WHERE organization_id = $1 AND role = 'admin'`,
      [orgId],
    );
    expect(rows[0].admins).toBe(1);
  });
});
