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
| GET    | `/projects/:id/boards`   | viewer; cada quadro traz `itemCount` (sem excluídos e descartados) |
| POST   | `/projects/:id/boards`   | admin `{name}`; cria as 8 colunas padrão e a raia "Padrão" |
| GET    | `/boards/:id`            | viewer; quadro com colunas, raias e itens         |
| PATCH  | `/boards/:id`            | admin `{name?, archived?, commitmentColumnId?, deliveryColumnId?, policy?, settings?}`; os pontos aceitam `null`; compromisso antes da entrega (422 `invalid_flow_points`) |
| DELETE | `/boards/:id`            | admin (arquiva)                                   |
| GET    | `/boards/:id/metrics`    | viewer; métricas de fluxo; `?days=` (padrão 30, até 366) ou `?from=&to=`, mais `type`, `laneId` e `assignee` (id ou `none`) |

`GET /boards/:id` devolve também `commitmentColumnId`, `deliveryColumnId`, `policy` (regras gerais) e `settings`
(`{card: {fields, rules, tagColors}}`, completado com o padrão). Regras: até 30, cada uma com 1 a 10
condições (E lógico) e uma cor da paleta fechada (`red`, `orange`, `amber`, `green`, `teal`,
`blue`, `violet`, `gray`).

## Colunas e raias

Todas exigem admin do projeto e vão para a auditoria.

| Método | Rota                             | Corpo / observação |
| ------ | -------------------------------- | ------------------ |
| POST   | `/boards/:id/columns`            | `{name, state?, isSplit?, index?, wipLimit?, wipPolicy?, definitionOfDone?}`; sem `index`, entra antes da última |
| PUT    | `/boards/:id/columns/order`      | `{ids}` com todas as colunas vivas; 422 `invalid_order` ou `invalid_flow_points` |
| PATCH  | `/columns/:id`                   | campos acima; ligar/desligar a divisão devolve os itens para "Fazendo" |
| DELETE | `/columns/:id?moveTo=`           | com itens exige `moveTo` (422 `column_not_empty` com `details.count`); recusa a última coluna (`last_column`) e pontos de fluxo (`flow_point_column`) |
| POST   | `/boards/:id/swimlanes`          | `{name, kind?}`; urgência (`expedite`) entra no topo |
| PUT    | `/boards/:id/swimlanes/order`    | `{ids}` |
| PATCH  | `/swimlanes/:id`                 | `{name?, kind?, isDefault?: true, policy?}`; `policy` nula ou vazia remove o texto |
| DELETE | `/swimlanes/:id?moveTo=`         | itens vão para `moveTo` ou para a raia padrão; a padrão não pode ser excluída (`default_swimlane`) |

## Itens

| Método | Rota                    | Papel mínimo | Corpo                                                       |
| ------ | ----------------------- | ------------ | ----------------------------------------------------------- |
| POST   | `/boards/:id/items`     | member       | `{title, type?, description?, columnId?, swimlaneId?, priority?, assigneeId?, estimate?, originalEstimate?, remainingWork?, completedWork?, tags?}`; `type` é `story`, `bug`, `feature` ou `epic` (tarefa nasce em `POST /items/:id/tasks`); vai para o fim da célula |
| GET    | `/items/:id`            | viewer       |                                                             |
| PATCH  | `/items/:id`            | member       | `{version, …campos}`; na tarefa também `taskState` e `activity` |
| PATCH  | `/items/:id/move`       | member       | `{version, columnId, swimlaneId, isColumnDone?, index}`; `index` é a posição na célula de destino |
| DELETE | `/items/:id`            | member       | exclusão lógica; só de item sem vínculos (422 `item_linked`, com `linkedKeys`) |
| POST   | `/items/:id/restore`    | member       | desfaz a exclusão                                           |
| POST   | `/items/:id/discard`    | member       | `{version, reason}`; só no upstream (422 `not_upstream`)     |
| POST   | `/items/:id/undiscard`  | member       | `{version}`; volta à primeira coluna e raia padrão, no fim    |
| GET    | `/projects/:id/items`   | viewer       | lista filtrada; ver abaixo                                  |

`GET /projects/:id/items` aceita `q`, `type`, `assignee` (uuid ou `none`), `tag`, `priority`
(listas separadas por vírgula), `blocked` (`yes`/`no`), `staleDays`, `boardId`, `status`
(`open`, `done`, `discarded`, `all`; padrão `open`), `limit` (até 100) e `cursor` (número do
item). Ordena do mais novo para o mais antigo e devolve `{data, nextCursor}`; cada item traz
`boardName`, `columnName` e `state`. Item descartado não move nem transfere (422 `item_discarded`).

Todas as alterações de item devolvem o item com a nova `version`.

### Estimativa e tarefas (como no Azure Boards)

| Tipo       | Estimativa própria (`estimate`) | Horas (`originalEstimate`, `remainingWork`, `completedWork`) | Tarefas filhas |
| ---------- | ------------------------------- | ---------------------------------------------------------------- | -------------- |
| História   | não tem                         | não tem                                                          | sim            |
| Bug        | Pontos de História              | sim                                                              | sim            |
| Feature    | Esforço                         | não tem                                                          | não            |
| Épico      | Esforço                         | não tem                                                          | não            |
| Tarefa     | não tem                         | sim                                                              | não            |

- A tarefa é filha de uma história ou bug e forma a lista de tarefas do cartão. Não ocupa coluna, raia
  nem posição: `columnId`, `swimlaneId` e `position` vêm nulos, e mover, transferir ou descartar dá
  422 `task_off_board`.
- A tarefa tem estado próprio, `taskState`: `new` (Novo), `active` (Ativo) ou `closed` (Fechado).
  Ativo preenche o início do trabalho; Fechado preenche a conclusão. Também tem `activity`:
  `deployment`, `design`, `development`, `documentation`, `requirements` ou `testing`.
- O pai traz a soma das tarefas: `taskTotal`, `taskDone`, `taskOriginalEstimate`,
  `taskRemainingWork` e `taskCompletedWork`. Cada item traz `parentId`.
- O quadro (`GET /boards/:id`) devolve os cartões em `items` e as tarefas em `tasks`.
- Transferir o pai leva as tarefas junto. O vínculo entre pai e tarefa também impede apagar: é preciso
  desvincular antes. Cada item traz em `linkedKeys` as chaves dos itens ligados a ele.
- Erros: `estimate_not_allowed` (estimativa em história ou tarefa), `hours_not_allowed` (horas fora
  de tarefa e bug), `invalid_task_parent` (pai que não é história nem bug), `task_cannot_be_parent`,
  `task_type_change` (tarefa não muda de tipo, nem outro tipo vira tarefa) e `task_fields` (estado ou
  atividade fora de tarefa). Ao mudar o tipo, campos que o novo tipo não tem são apagados.

## Detalhe do item

| Método | Rota                              | Papel mínimo | Corpo / observação |
| ------ | --------------------------------- | ------------ | ------------------ |
| POST   | `/items/:id/transfer`             | member       | `{boardId, version}`; vai para a primeira coluna e a raia padrão do quadro de destino, no fim. Mantém chave, histórico, comentários, anexos e vínculos |
| GET    | `/projects/:id/search?q&limit`    | viewer       | Busca por número (`12`, `KB-12`) ou título; até 50 resultados |
| GET    | `/items/:id/comments`             | viewer       | |
| POST   | `/items/:id/comments`             | member       | `{body, mentions?: uuid[]}`; menções só de membros do projeto |
| GET    | `/items/:id/tasks`                | viewer       | Tarefas filhas (checklist do cartão) |
| POST   | `/items/:id/tasks`                | member       | `{title, description?, priority?, assigneeId?, activity?, originalEstimate?, remainingWork?, completedWork?, tags?}`; só em história ou bug; nasce no estado Novo |
| GET    | `/items/:id/links`                | viewer       | Cada vínculo vem com a relação vista do item pedido (`blocks` ↔ `blocked_by` etc.) |
| POST   | `/items/:id/links`                | member       | `{relation, targetId}`; relações: `parent`, `child`, `related`, `blocks`, `blocked_by`, `duplicates`, `duplicated_by` |
| DELETE | `/links/:id`                      | member       | |
| GET    | `/items/:id/attachments`          | viewer       | |
| POST   | `/items/:id/attachments`          | member       | `multipart/form-data` com um arquivo; até 60 MB |
| GET    | `/attachments/:id/download`       | viewer       | Sempre como download; `?inline=1` exibe só imagens PNG, JPEG, GIF e WebP |
| DELETE | `/attachments/:id`                | member       | Só o autor ou um admin do projeto |
| GET    | `/items/:id/history?limit&cursor` | viewer       | Mais recente primeiro; `{data, nextCursor}` |

Vínculos, comentários, tarefas e anexos também geram entradas no histórico do item.

## Minha conta

| Método | Rota                | Corpo / observação |
| ------ | ------------------- | ------------------ |
| PATCH  | `/me`               | `{name?, preferences?: {theme?, homeBoardId?, sidebarCollapsed?}}`; preferências são mescladas |
| POST   | `/me/password`      | `{currentPassword, newPassword}` (mín. 8); 422 `wrong_password`; encerra as outras sessões; 10 por minuto |
| POST   | `/me/avatar`        | `multipart/form-data`; PNG, JPEG ou WebP conferidos pelo conteúdo, até 2 MB (415 `unsupported_file_type`) |
| DELETE | `/me/avatar`        | |
| GET    | `/avatars/:arquivo` | público, em endereço não adivinhável; `nosniff` e CSP `sandbox` |

`GET /auth/me` passa a trazer `preferences`.
