import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkItem, WorkItemLink } from '@foton/shared';
import { afterAll, describe, expect, it } from 'vitest';
import {
  addPerson,
  auth,
  createBoard,
  createItem,
  createOrg,
  createProject,
  getBoard,
  http,
  registerUser,
  scaffold,
  setupApp,
  type TestUser,
} from './helpers';

const uploadDir = mkdtempSync(join(tmpdir(), 'kanban-uploads-'));
const ctx = setupApp({ config: { uploadDir } });
afterAll(() => rmSync(uploadDir, { recursive: true, force: true }));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function links(user: TestUser, item: WorkItem): Promise<WorkItemLink[]> {
  const res = await http(ctx).get(`/api/v1/items/${item.id}/links`).set(auth(user)).expect(200);
  return res.body.data;
}

const link = (user: TestUser, item: WorkItem, relation: string, target: WorkItem) =>
  http(ctx)
    .post(`/api/v1/items/${item.id}/links`)
    .set(auth(user))
    .send({ relation, targetId: target.id });

describe('transferência entre quadros', () => {
  it('mantém identificador, histórico e comentários e troca de quadro', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const item = await createItem(ctx, admin, board.id, { title: 'Vai mudar de quadro' });
    await http(ctx)
      .post(`/api/v1/items/${item.id}/comments`)
      .set(auth(admin))
      .send({ body: 'Comentário antes da transferência' })
      .expect(201);

    const res = await http(ctx)
      .post(`/api/v1/items/${item.id}/transfer`)
      .set(auth(admin))
      .send({ boardId: other.id, version: item.version })
      .expect(200);
    const moved: WorkItem = res.body;
    const target = await getBoard(ctx, admin, other.id);
    expect(moved.key).toBe(item.key);
    expect(moved.boardId).toBe(other.id);
    expect(moved.columnId).toBe(target.columns[0]!.id);
    expect(moved.swimlaneId).toBe(target.swimlanes.find((s) => s.isDefault)!.id);
    expect(moved.commentCount).toBe(1);
    expect(target.items.map((i) => i.id)).toContain(item.id);
    expect((await getBoard(ctx, admin, board.id)).items.map((i) => i.id)).not.toContain(item.id);

    const { rows } = await ctx.pool.query<{ board_id: string; left_at: Date | null }>(
      'SELECT board_id, left_at FROM column_transitions WHERE item_id = $1 ORDER BY id',
      [item.id],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]!.board_id).toBe(board.id);
    expect(rows[0]!.left_at).not.toBeNull();
    expect(rows[1]!.board_id).toBe(other.id);
    expect(rows[1]!.left_at).toBeNull();

    const history = await http(ctx)
      .get(`/api/v1/items/${item.id}/history`)
      .set(auth(admin))
      .expect(200);
    const fields = history.body.data.map((e: { field: string }) => e.field);
    expect(fields).toEqual(expect.arrayContaining(['created', 'board', 'column']));
  });

  it('recusa versão antiga, o mesmo quadro e quadro de outro projeto', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const foreignProject = await createProject(ctx, admin, orgId);
    const foreign = await createBoard(ctx, admin, foreignProject.id);
    const item = await createItem(ctx, admin, board.id);
    const send = (boardId: string, version: number) =>
      http(ctx)
        .post(`/api/v1/items/${item.id}/transfer`)
        .set(auth(admin))
        .send({ boardId, version });

    const stale = await send(other.id, item.version + 5).expect(409);
    expect(stale.body.error.code).toBe('version_conflict');
    expect((await send(board.id, item.version).expect(422)).body.error.code).toBe('same_board');
    expect((await send(foreign.id, item.version).expect(422)).body.error.code).toBe(
      'invalid_board',
    );
  });

  it('leitor não transfere e quem é de fora recebe 404', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const viewer = await addPerson(ctx, admin, orgId, project.id, 'viewer');
    const outsider = await registerUser(ctx);
    const item = await createItem(ctx, admin, board.id);
    const body = { boardId: other.id, version: item.version };
    await http(ctx)
      .post(`/api/v1/items/${item.id}/transfer`)
      .set(auth(viewer))
      .send(body)
      .expect(403);
    await http(ctx)
      .post(`/api/v1/items/${item.id}/transfer`)
      .set(auth(outsider))
      .send(body)
      .expect(404);
  });
});

describe('vínculos', () => {
  it('grava uma direção e mostra o inverso no outro item', async () => {
    const { admin, board } = await scaffold(ctx);
    const a = await createItem(ctx, admin, board.id, { title: 'A' });
    const b = await createItem(ctx, admin, board.id, { title: 'B' });
    const c = await createItem(ctx, admin, board.id, { title: 'C' });
    await link(admin, a, 'child', b).expect(201); // A é pai de B
    await link(admin, a, 'blocks', c).expect(201);
    await link(admin, c, 'related', b).expect(201);

    const rel = (list: WorkItemLink[]) => list.map((l) => `${l.relation}:${l.item.title}`).sort();
    expect(rel(await links(admin, a))).toEqual(['blocks:C', 'child:B']);
    expect(rel(await links(admin, b))).toEqual(['parent:A', 'related:C']);
    expect(rel(await links(admin, c))).toEqual(['blocked_by:A', 'related:B']);

    const { rows } = await ctx.pool.query('SELECT 1 FROM work_item_links WHERE project_id = $1', [
      a.projectId,
    ]);
    expect(rows).toHaveLength(3);

    // O vínculo inverso já existe: "B é filho de A" é o mesmo registro.
    expect((await link(admin, b, 'parent', a).expect(409)).body.error.code).toBe('link_exists');
    // "Relacionado" é simétrico: a outra direção também é duplicata.
    expect((await link(admin, b, 'related', c).expect(409)).body.error.code).toBe('link_exists');
  });

  it('um pai por item, sem ciclos, sem auto-vínculo e só no mesmo projeto', async () => {
    const { admin, orgId, board } = await scaffold(ctx);
    const a = await createItem(ctx, admin, board.id, { title: 'A' });
    const b = await createItem(ctx, admin, board.id, { title: 'B' });
    const c = await createItem(ctx, admin, board.id, { title: 'C' });
    const d = await createItem(ctx, admin, board.id, { title: 'D' });
    await link(admin, b, 'parent', a).expect(201);
    await link(admin, c, 'parent', b).expect(201);

    expect((await link(admin, b, 'parent', d).expect(409)).body.error.code).toBe(
      'already_has_parent',
    );
    expect((await link(admin, a, 'parent', c).expect(422)).body.error.code).toBe('parent_cycle');
    expect((await link(admin, a, 'related', a).expect(422)).body.error.code).toBe('self_link');

    const otherProject = await createProject(ctx, admin, orgId);
    const otherBoard = await createBoard(ctx, admin, otherProject.id);
    const foreign = await createItem(ctx, admin, otherBoard.id);
    expect((await link(admin, a, 'related', foreign).expect(422)).body.error.code).toBe(
      'invalid_link_target',
    );
  });

  it('o banco recusa ciclo de pai mesmo fora da API', async () => {
    const { admin, board } = await scaffold(ctx);
    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, board.id);
    const insert = (source: string, target: string) =>
      ctx.pool.query(
        `INSERT INTO work_item_links (project_id, source_id, target_id, type, created_by)
         VALUES ($1, $2, $3, 'parent', $4)`,
        [a.projectId, source, target, admin.id],
      );
    await insert(a.id, b.id);
    await expect(insert(b.id, a.id)).rejects.toMatchObject({
      constraint: 'work_item_links_parent_cycle',
    });
  });

  it('remover o vínculo tira dos dois lados; leitor não vincula', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const viewer = await addPerson(ctx, admin, orgId, project.id, 'viewer');
    const a = await createItem(ctx, admin, board.id);
    const b = await createItem(ctx, admin, board.id);
    await link(viewer, a, 'related', b).expect(403);
    const created = await link(admin, a, 'blocks', b).expect(201);
    expect(created.body.relation).toBe('blocks');
    await http(ctx).delete(`/api/v1/links/${created.body.id}`).set(auth(viewer)).expect(403);
    await http(ctx).delete(`/api/v1/links/${created.body.id}`).set(auth(admin)).expect(204);
    expect(await links(admin, a)).toEqual([]);
    expect(await links(admin, b)).toEqual([]);
  });
});

describe('comentários e menções', () => {
  it('menciona só membros do projeto e atualiza o contador do cartão', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id, 'member');
    const orgOnly = await addPerson(ctx, admin, orgId);
    const item = await createItem(ctx, admin, board.id);

    const res = await http(ctx)
      .post(`/api/v1/items/${item.id}/comments`)
      .set(auth(member))
      .send({ body: '@Admin pode revisar?', mentions: [admin.id, admin.id] })
      .expect(201);
    expect(res.body.author.id).toBe(member.id);
    expect(res.body.mentions.map((m: { id: string }) => m.id)).toEqual([admin.id]);

    const refused = await http(ctx)
      .post(`/api/v1/items/${item.id}/comments`)
      .set(auth(member))
      .send({ body: 'Oi', mentions: [orgOnly.id] })
      .expect(422);
    expect(refused.body.error.code).toBe('mention_not_member');

    const list = await http(ctx)
      .get(`/api/v1/items/${item.id}/comments`)
      .set(auth(member))
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    const card = (await getBoard(ctx, admin, board.id)).items.find((i) => i.id === item.id)!;
    expect(card.commentCount).toBe(1);
  });

  it('leitor lê mas não comenta; quem é de fora recebe 404', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const viewer = await addPerson(ctx, admin, orgId, project.id, 'viewer');
    const outsider = await registerUser(ctx);
    const item = await createItem(ctx, admin, board.id);
    const url = `/api/v1/items/${item.id}/comments`;
    await http(ctx).get(url).set(auth(viewer)).expect(200);
    await http(ctx).post(url).set(auth(viewer)).send({ body: 'oi' }).expect(403);
    await http(ctx).get(url).set(auth(outsider)).expect(404);
  });
});

describe('checklist', () => {
  it('inclui em ordem, reordena, marca, remove e registra no histórico', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    const add = async (text: string) =>
      (
        await http(ctx)
          .post(`/api/v1/items/${item.id}/checklist`)
          .set(auth(admin))
          .send({ text })
          .expect(201)
      ).body;
    const one = await add('Um');
    await add('Dois');
    const three = await add('Três');

    await http(ctx)
      .patch(`/api/v1/checklist/${three.id}`)
      .set(auth(admin))
      .send({ index: 0, done: true })
      .expect(200);
    await http(ctx).delete(`/api/v1/checklist/${one.id}`).set(auth(admin)).expect(204);

    const list = await http(ctx)
      .get(`/api/v1/items/${item.id}/checklist`)
      .set(auth(admin))
      .expect(200);
    expect(list.body.data.map((c: { text: string; done: boolean }) => [c.text, c.done])).toEqual([
      ['Três', true],
      ['Dois', false],
    ]);

    const history = await http(ctx)
      .get(`/api/v1/items/${item.id}/history`)
      .set(auth(admin))
      .expect(200);
    const fields = history.body.data.map((e: { field: string }) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['checklist_added', 'checklist_done', 'checklist_removed']),
    );
  });
});

describe('anexos', () => {
  const upload = (user: TestUser, item: WorkItem, content: Buffer, name: string, type: string) =>
    http(ctx)
      .post(`/api/v1/items/${item.id}/attachments`)
      .set(auth(user))
      .attach('file', content, { filename: name, contentType: type });

  it('envia, lista, baixa com cabeçalhos seguros e remove o arquivo do disco', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const member = await addPerson(ctx, admin, orgId, project.id, 'member');
    const item = await createItem(ctx, admin, board.id);

    const res = await upload(member, item, PNG, '../../evil "nome".png', 'image/png').expect(201);
    expect(res.body.fileName).toBe('evil nome.png');
    expect(res.body.sizeBytes).toBe(PNG.length);

    const list = await http(ctx)
      .get(`/api/v1/items/${item.id}/attachments`)
      .set(auth(admin))
      .expect(200);
    expect(list.body.data).toHaveLength(1);

    const download = await http(ctx)
      .get(`/api/v1/attachments/${res.body.id}/download`)
      .set(auth(admin))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(Buffer.compare(download.body as Buffer, PNG)).toBe(0);
    expect(download.headers['content-type']).toBe('image/png');
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['content-security-policy']).toContain('sandbox');

    const inline = await http(ctx)
      .get(`/api/v1/attachments/${res.body.id}/download?inline=1`)
      .set(auth(admin))
      .expect(200);
    expect(inline.headers['content-disposition']).toMatch(/^inline;/);

    const card = (await getBoard(ctx, admin, board.id)).items.find((i) => i.id === item.id)!;
    expect(card.attachmentCount).toBe(1);

    const stored = join(uploadDir, item.projectId);
    expect(readdirSync(stored)).toHaveLength(1);
    await http(ctx).delete(`/api/v1/attachments/${res.body.id}`).set(auth(admin)).expect(204);
    expect(readdirSync(stored)).toHaveLength(0);
  });

  it('recusa tipo não permitido, leitor e quem é de fora', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const viewer = await addPerson(ctx, admin, orgId, project.id, 'viewer');
    const outsider = await registerUser(ctx);
    const item = await createItem(ctx, admin, board.id);

    const html = await upload(
      admin,
      item,
      Buffer.from('<script>1</script>'),
      'x.html',
      'text/html',
    ).expect(415);
    expect(html.body.error.code).toBe('unsupported_file_type');
    await upload(viewer, item, PNG, 'a.png', 'image/png').expect(403);
    await upload(outsider, item, PNG, 'a.png', 'image/png').expect(404);

    const ok = await upload(admin, item, PNG, 'a.png', 'image/png').expect(201);
    await http(ctx)
      .get(`/api/v1/attachments/${ok.body.id}/download`)
      .set(auth(outsider))
      .expect(404);
    await http(ctx).get(`/api/v1/attachments/${ok.body.id}/download`).set(auth(viewer)).expect(200);
  });

  it('recusa arquivo acima de 60 MB sem deixar resto no disco', async () => {
    const { admin, board } = await scaffold(ctx);
    const item = await createItem(ctx, admin, board.id);
    const big = Buffer.alloc(61 * 1024 * 1024, 1);
    const res = await upload(admin, item, big, 'grande.pdf', 'application/pdf').expect(413);
    expect(res.body.error.code).toBe('file_too_large');
    const dir = join(uploadDir, item.projectId);
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([]);
    const { rows } = await ctx.pool.query('SELECT 1 FROM attachments WHERE item_id = $1', [
      item.id,
    ]);
    expect(rows).toHaveLength(0);
  }, 30_000);

  it('só quem enviou ou um admin remove', async () => {
    const { admin, orgId, project, board } = await scaffold(ctx);
    const author = await addPerson(ctx, admin, orgId, project.id, 'member');
    const colleague = await addPerson(ctx, admin, orgId, project.id, 'member');
    const item = await createItem(ctx, admin, board.id);
    const res = await upload(author, item, PNG, 'a.png', 'image/png').expect(201);
    await http(ctx).delete(`/api/v1/attachments/${res.body.id}`).set(auth(colleague)).expect(403);
    await http(ctx).delete(`/api/v1/attachments/${res.body.id}`).set(auth(author)).expect(204);
    expect(existsSync(join(uploadDir, item.projectId, res.body.id))).toBe(false);
  });
});

describe('histórico e busca', () => {
  it('pagina o histórico do mais recente para o mais antigo', async () => {
    const { admin, board } = await scaffold(ctx);
    let item = await createItem(ctx, admin, board.id, { title: 'v0' });
    for (let i = 1; i <= 3; i++) {
      const res = await http(ctx)
        .patch(`/api/v1/items/${item.id}`)
        .set(auth(admin))
        .send({ version: item.version, title: `v${i}` })
        .expect(200);
      item = res.body;
    }
    const first = await http(ctx)
      .get(`/api/v1/items/${item.id}/history?limit=2`)
      .set(auth(admin))
      .expect(200);
    expect(first.body.data.map((e: { newValue: unknown }) => e.newValue)).toEqual(['v3', 'v2']);
    expect(first.body.data[0].actor.id).toBe(admin.id);
    const second = await http(ctx)
      .get(`/api/v1/items/${item.id}/history?limit=2&cursor=${first.body.nextCursor}`)
      .set(auth(admin))
      .expect(200);
    expect(second.body.data.map((e: { field: string }) => e.field)).toEqual(['title', 'created']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('busca por identificador e título em todos os quadros do projeto', async () => {
    const { admin, project, board } = await scaffold(ctx);
    const other = await createBoard(ctx, admin, project.id);
    const a = await createItem(ctx, admin, board.id, { title: 'Relatório de horas' });
    await createItem(ctx, admin, other.id, { title: 'Relatório financeiro' });
    await createItem(ctx, admin, other.id, { title: 'Outra coisa' });
    const search = (q: string) =>
      http(ctx)
        .get(`/api/v1/projects/${project.id}/search`)
        .query({ q })
        .set(auth(admin))
        .expect(200)
        .then((r) => r.body.data.map((i: { title: string }) => i.title).sort());

    expect(await search('relatório')).toEqual(['Relatório de horas', 'Relatório financeiro']);
    expect(await search(a.key)).toEqual(['Relatório de horas']);
    expect(await search('100%')).toEqual([]);

    const outsider = await registerUser(ctx);
    const orgId = await createOrg(ctx, outsider);
    expect(orgId).toBeTruthy();
    await http(ctx)
      .get(`/api/v1/projects/${project.id}/search`)
      .query({ q: 'x' })
      .set(auth(outsider))
      .expect(404);
  });
});
