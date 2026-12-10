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
| 409    | `version_conflict` (`details.current` traz o item atual), `email_taken`, `slug_taken`, `project_key_taken`, `already_member`, `last_admin` |
| 422    | `wip_limit_reached`, `assignee_not_member`, `not_org_member`, `invalid_column`, `invalid_swimlane`, `column_not_split` |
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
