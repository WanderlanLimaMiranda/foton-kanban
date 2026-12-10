# API v1

Base: `/api/v1`. Corpo e respostas em JSON. Rotas autenticadas exigem
`Authorization: Bearer <accessToken>`.

## Erros

```json
{ "error": { "code": "version_conflict", "message": "…", "details": {} } }
```

| Status | Códigos comuns                                                                 |
| ------ | ------------------------------------------------------------------------------ |
| 400    | `validation_error` (detalhes do Zod em `details`)                              |
| 401    | `unauthorized`                                                                 |
| 403    | `forbidden` (tem vínculo, mas o papel não basta)               |
| 404    | `not_found` (também quando não há vínculo com o recurso)                       |
| 409    | `version_conflict` (`details.current` traz o item atual), `email_taken`, `slug_taken`, `project_key_taken`, `already_member`, `last_admin`, `link_exists`, `already_has_parent` |
| 422    | `wip_limit_reached`, `assignee_not_member`, `not_org_member`, `invalid_column`, `invalid_swimlane`, `column_not_split`, `self_link`, `invalid_link_target`, `parent_cycle`, `mention_not_member`, `invalid_board`, `same_board`, `board_archived` |
| 413    | `file_too_large` (anexo acima de 60 MB)                                        |
| 415    | `unsupported_file_type` (tipo fora da lista permitida)                         |
| 429    | `rate_limited`                                                                 |

## Paginação

Listas de organizações, componentes, projetos e equipe aceitam `?limit=` (até 200) e `?cursor=` e
respondem `{ "data": [...], "nextCursor": "…" | null }`.

## Autenticação

| Método | Rota             | Observação                                                       |
| ------ | ---------------- | ---------------------------------------------------------------- |
| POST   | `/auth/register` | `{name, email, password}` (senha ≥ 8). 201 com `{accessToken, user}` e cookie de sessão |
| POST   | `/auth/login`    | `{email, password}`. Limitado por IP e por conta                 |
| POST   | `/auth/refresh`  | Usa o cookie `kb_refresh`; gira o token e devolve `{accessToken, user}` |
| POST   | `/auth/logout`   | Revoga a sessão e apaga o cookie                                 |
| GET    | `/auth/me`       | Usuário atual e organizações                                     |
| GET    | `/health`        | Saúde da API e do banco (sem autenticação)                       |

## Organizações e componentes

| Método | Rota                                   | Papel mínimo         |
| ------ | -------------------------------------- | -------------------- |
| GET    | `/organizations`                       | autenticado          |
| POST   | `/organizations`                       | autenticado (vira admin) `{name, slug}` |
| GET    | `/organizations/:id`                   | componente           |
| PATCH  | `/organizations/:id`                   | admin da org `{name}` |
| GET    | `/organizations/:id/members`           | componente           |
| POST   | `/organizations/:id/members`           | admin da org `{email, role}`; a pessoa precisa ter conta |
| PATCH  | `/organizations/:id/members/:userId`   | admin da org `{role}` |
| DELETE | `/organizations/:id/members/:userId`   | admin da org; remove também das equipes |

## Projetos e equipe

| Método | Rota                                   | Papel mínimo                         |
| ------ | -------------------------------------- | ------------------------------------ |
| GET    | `/organizations/:id/projects`          | componente (vê os projetos em que está; admin da org vê todos) |
| POST   | `/organizations/:id/projects`          | admin da org `{name, key, description?}` |
| GET    | `/projects/:id`                        | viewer                               |
| PATCH  | `/projects/:id`                        | admin `{name?, description?, archived?}` |
| DELETE | `/projects/:id`                        | admin (arquiva)                      |
| GET    | `/projects/:id/members`                | viewer                               |
| POST   | `/projects/:id/members`                | admin `{userId, role}`; precisa ser componente |
| PATCH  | `/projects/:id/members/:userId`        | admin `{role}`                       |
| DELETE | `/projects/:id/members/:userId`        | admin; desatribui os itens da pessoa |

## Quadros

| Método | Rota                     | Papel mínimo                                      |
| ------ | ------------------------ | ------------------------------------------------- |
| GET    | `/projects/:id/boards`   | viewer                                            |
| POST   | `/projects/:id/boards`   | admin `{name}`; cria as 8 colunas padrão e a raia "Padrão" |
| GET    | `/boards/:id`            | viewer; quadro com colunas, raias e itens         |
| PATCH  | `/boards/:id`            | admin `{name?, archived?}`                        |
| DELETE | `/boards/:id`            | admin (arquiva)                                   |

## Itens

| Método | Rota                    | Papel mínimo | Corpo                                                       |
| ------ | ----------------------- | ------------ | ----------------------------------------------------------- |
| POST   | `/boards/:id/items`     | member       | `{title, type?, description?, columnId?, swimlaneId?, priority?, assigneeId?, estimate?, tags?}`; vai para o fim da célula |
| GET    | `/items/:id`            | viewer       |                                                             |
| PATCH  | `/items/:id`            | member       | `{version, …campos}`                                        |
| PATCH  | `/items/:id/move`       | member       | `{version, columnId, swimlaneId, isColumnDone?, index}`; `index` é a posição na célula de destino |
| DELETE | `/items/:id`            | member       | exclusão lógica                                             |
| POST   | `/items/:id/restore`    | member       | desfaz a exclusão                                           |

Todas as alterações de item devolvem o item com a nova `version`.

## Detalhe do item

| Método | Rota                              | Papel mínimo | Corpo / observação |
| ------ | --------------------------------- | ------------ | ------------------ |
| POST   | `/items/:id/transfer`             | member       | `{boardId, version}`; vai para a primeira coluna e a raia padrão do quadro de destino, no fim. Mantém chave, histórico, comentários, anexos e vínculos |
| GET    | `/projects/:id/search?q&limit`    | viewer       | Busca por número (`12`, `KB-12`) ou título; até 50 resultados |
| GET    | `/items/:id/comments`             | viewer       | |
| POST   | `/items/:id/comments`             | member       | `{body, mentions?: uuid[]}`; menções só de membros do projeto |
| GET    | `/items/:id/checklist`            | viewer       | |
| POST   | `/items/:id/checklist`            | member       | `{text}`; entra no fim |
| PATCH  | `/checklist/:id`                  | member       | `{text?, done?, index?}` |
| DELETE | `/checklist/:id`                  | member       | |
| GET    | `/items/:id/links`                | viewer       | Cada vínculo vem com a relação vista do item pedido (`blocks` ↔ `blocked_by` etc.) |
| POST   | `/items/:id/links`                | member       | `{relation, targetId}`; relações: `parent`, `child`, `related`, `blocks`, `blocked_by`, `duplicates`, `duplicated_by` |
| DELETE | `/links/:id`                      | member       | |
| GET    | `/items/:id/attachments`          | viewer       | |
| POST   | `/items/:id/attachments`          | member       | `multipart/form-data` com um arquivo; até 60 MB |
| GET    | `/attachments/:id/download`       | viewer       | Sempre como download; `?inline=1` exibe só imagens PNG, JPEG, GIF e WebP |
| DELETE | `/attachments/:id`                | member       | Só o autor ou um admin do projeto |
| GET    | `/items/:id/history?limit&cursor` | viewer       | Mais recente primeiro; `{data, nextCursor}` |

Vínculos, comentários, checklist e anexos também geram entradas no histórico do item.
