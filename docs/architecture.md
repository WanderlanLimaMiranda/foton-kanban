# Arquitetura

## Visão geral

```
Navegador ──► Nginx (web) ──► /api ──► Fastify (api) ──► PostgreSQL 16
               SPA React
```

- **web**: SPA React 19 + TanStack Query + dnd-kit, servida pelo Nginx, que também faz proxy de `/api`.
- **api**: Fastify 5, validação com Zod (esquemas em `packages/shared`), SQL direto com `pg`.
- **db**: PostgreSQL 16. Migrações SQL com node-pg-migrate.

## Modelo

```
organizations ─┬─ memberships (componentes: org_role admin|member)
               └─ projects ─┬─ project_members (equipe: viewer|member|admin)
                            └─ boards ─┬─ board_columns (estado, WIP, divisão Fazendo/Feito)
                                       ├─ swimlanes (padrão e expedite)
                                       └─ work_items ─ links, comentários, anexos,
                                                       activity_log, column_transitions
                                          (tarefas são work_items filhos, ligados por um link "parent")
```

Decisões do prompt v2 aplicadas:

- O item **não tem campo de estado**: o estado (a fazer, em andamento, concluído) vem da coluna.
- Em coluna dividida, `is_column_done` diz se o item está em "Feito"; um gatilho impede o valor em coluna
  não dividida.
- A chave do item (`KB-12`) usa uma sequência por projeto (`projects.item_seq`).
- Itens podem ser transferidos entre quadros do mesmo projeto; links só entre itens do mesmo projeto e
  gravados em um sentido.
- História, bug, feature e épico são aceitos em qualquer quadro.
- Tarefas seguem o Azure Boards: são filhas de uma história ou bug e aparecem como lista de tarefas no
  cartão do pai, sem coluna, raia nem posição. Têm estado próprio (`task_state`: Novo, Ativo, Fechado),
  atividade e horas (estimativa original, trabalho restante, trabalho concluído). O pai soma as horas
  das filhas.
- Estimativa por tipo: a história não tem estimativa própria (vem das horas das tarefas); o bug tem
  Pontos de História e horas; feature e épico têm Esforço. Restrições `CHECK` no banco garantem isso.

### Integridade no banco

Chaves estrangeiras compostas garantem que nada aponte para fora do seu contexto:

- `work_items (board_id, project_id)` → `boards`: o item fica no projeto do quadro.
- `(column_id, board_id)` e `(swimlane_id, board_id)`: coluna e raia são do mesmo quadro.
- `(project_id, assignee_id)` → `project_members` com `ON DELETE SET NULL (assignee_id)`: só membros da
  equipe são responsáveis, e sair da equipe desatribui.
- `project_members (organization_id, user_id)` → `memberships ON DELETE CASCADE`: só componentes da
  organização entram na equipe; sair da organização tira a pessoa de todos os projetos.

Erros de restrição são traduzidos para códigos de API (`assignee_not_member`, `invalid_column` etc.).

## Autorização

- Papéis por projeto: `viewer < member < admin`. Admin da organização é admin em todos os projetos dela.
- `viewer` lê; `member` cria e altera itens; `admin` gerencia quadros, colunas e equipe.
- Quem não tem vínculo recebe **404**, não 403, para não revelar que o recurso existe.
- Não é possível remover ou rebaixar o último admin de uma organização ou projeto. A verificação trava a
  linha da organização ou do projeto (`FOR UPDATE`) para evitar corrida entre duas remoções.

## Autenticação

- Senhas com argon2id (parâmetros OWASP). Login com usuário inexistente verifica um hash falso, para o
  tempo de resposta não revelar quais e-mails existem.
- Token de acesso JWT de 15 minutos, devolvido no corpo e guardado só em memória no cliente.
- Sessão por token de renovação opaco em cookie `httpOnly`, `SameSite=Lax`, `Secure`, restrito a
  `/api/v1/auth`. No banco fica só o sha256.
- Cada renovação gira o token. Reuso de um token já girado revoga a família inteira, com tolerância de
  10 segundos para abas concorrentes.

### Limites de login e o compromisso aceito

Três camadas:

1. Limite por IP do plugin de rate limit (`LOGIN_RATE_LIMIT_PER_MINUTE`).
2. Falhas por par (e-mail, IP): no máximo o mesmo limite por minuto.
3. Teto global de falhas por e-mail: 5× o limite em 15 minutos, contra ataque distribuído por muitos IPs.
   IPs que já fizeram login com sucesso nessa conta ficam isentos do teto.

**Compromisso:** durante um ataque distribuído contra uma conta, o dono legítimo que tentar entrar de
um IP novo fica bloqueado por até 15 minutos. Resolver isso de vez exige decisão de produto: CAPTCHA
depois de N falhas, segundo fator ou cookie de dispositivo confiável. Os contadores ficam em memória;
com mais de uma instância da API, precisam ir para um armazenamento compartilhado.

O IP do cliente só é lido de `X-Forwarded-For` quando há proxies confiáveis declarados em
`TRUST_PROXY_HOPS` (1 no Compose, por causa do Nginx).

## Quadro

- **Ordem**: posição fracionária (`numeric`) por célula (coluna × raia × Fazendo/Feito). Inserir entre
  dois itens usa a média; quando a folga fica abaixo de 1e-6, a célula é renumerada em múltiplos de 1024.
- **Concorrência otimista**: toda alteração envia `version`. Versão antiga recebe 409
  `version_conflict` com o item atual em `details.current`; a interface mostra a versão nova e pede para
  refazer.
- **WIP**: coluna no limite não recebe mais itens (422 `wip_limit_reached`), ao mover, criar, transferir
  ou restaurar. A coluna de destino é travada durante a contagem. Reduzir o limite não tira os itens que
  já estão nela; a coluna só fica destacada. `wip_exceeded` existe apenas em históricos antigos.
- **Tempos**: cada troca de coluna fecha e abre uma `column_transitions`. `started_at` e `completed_at`
  são gravados na primeira entrada em coluna em andamento e concluída. Servem às métricas.
- **Métricas**: `GET /boards/:id/metrics` lê as passagens e `computeBoardMetrics`
  (`packages/shared/src/metrics.ts`) calcula tudo na hora, sem tabela própria. Os dias seguem o fuso
  de São Paulo. Os tempos contam da primeira entrada em cada ponto; item que voltou da conclusão não
  conta como concluído. Só valem passagens pelo próprio quadro, e o período nunca começa antes da
  criação dele. Sem ponto de compromisso ou de entrega, vale o estado das colunas. A tela fica em
  `/b/:id/metricas`, com período e filtros na URL.
- **Políticas da coluna**: definição de pronto e política de WIP são texto puro da coluna. Aparecem no
  ícone de informação do título; a definição de pronto aparece também no detalhe do item e em um
  aviso ao mover o cartão para a coluna, sem impedir o movimento.
- **Políticas do quadro e das raias**: texto em `boards.policy` e `swimlanes.policy`. O botão Políticas do
  quadro reúne regras gerais, colunas, limites e raias; todos leem, só admin edita.
- **Exclusão** é lógica (`deleted_at`) e pode ser desfeita (`POST /items/:id/restore`).
- **Upstream e downstream**: cada quadro tem ponto de compromisso e ponto de entrega
  (`boards.commitment_column_id` e `delivery_column_id`, com FK composta que garante coluna do
  próprio quadro). Colunas antes do compromisso são opções; sem ponto definido, valem as colunas
  `todo`. O lead time conta do compromisso à entrega; o "lead time do sistema" segue da criação à
  conclusão. Voltar do downstream para o upstream registra `commitment` no histórico.
- **Descarte** (`discarded_at`, `discard_reason`, CHECK exige motivo) só vale no upstream. O item
  descartado mantém a coluna, mas sai do quadro, das contagens de WIP e das posições; a transição
  aberta é fechada e reaberta ao restaurar.
- **Colunas excluídas** não são apagadas: `DELETE` apagaria em cascata as `column_transitions` e as
  métricas. A coluna recebe `deleted_at` e uma posição negativa única (CHECK
  `(deleted_at IS NULL) = (position > 0)`); a unicidade de posição é DEFERRABLE para renumerar dentro
  da transação. Itens vivos vão para a coluna de destino com transição registrada.
- **Aparência dos cartões** fica em `boards.settings` (JSON validado por Zod na escrita e completado
  na leitura): campos visíveis, regras de cor e cores das tags. As regras são avaliadas no navegador
  com a mesma função do pacote compartilhado.
- **Auditoria**: ações administrativas (papéis, equipe, quadros, arquivamento) vão para `audit_log`;
  mudanças de item vão para `activity_log`, um registro por campo alterado.

## Detalhe do item

- **Vínculos** são gravados num só sentido (`parent`, `related`, `blocks`, `duplicates`); o inverso
  (`child`, `blocked_by`, `duplicated_by`) é derivado na leitura. `related` é normalizado com
  `source_id < target_id` (CHECK), para não haver dois registros do mesmo par. Um item tem no máximo um
  pai (índice único) e o gatilho `check_parent_cycle` recusa ciclos, sob um advisory lock por projeto
  para que duas inserções simultâneas não fechem um ciclo.
- **Anexos** passam por streaming (`@fastify/multipart`), com limite de 60 MB e lista de tipos
  permitidos. O arquivo é gravado em `UPLOAD_DIR/<projeto>/<uuid>`; o nome enviado só vai para o
  banco, depois de limpo. O download exige autenticação e sai com `nosniff`,
  `Content-Security-Policy: default-src 'none'; sandbox` e `Content-Disposition: attachment`, exceto
  imagens rasterizadas pedidas com `?inline=1`.
- **Transferência** mantém id, chave, histórico e tudo o que pende do item; troca quadro, coluna e
  raia numa transação, fecha a transição de coluna aberta e registra `board` e `column` no histórico.
- **Menções** são validadas contra a equipe do projeto no servidor; a interface só sugere membros.

## Conta

- Foto de perfil em `UPLOAD_DIR/avatars/<uuid>.<ext>`, servida sem autenticação num endereço não
  adivinhável, com o tipo conferido pelos bytes iniciais e CSP `sandbox`. Trocar a foto apaga a antiga.
- Trocar a senha exige a atual e revoga os refresh tokens das outras sessões.
- Preferências (`users.preferences`, JSON) guardam tema e menu recolhido, para valerem em todos os
  aparelhos.

## Frontend

- Moldura com menu lateral (projeto: visão geral, quadros com contagem, itens, equipe; organização:
  projetos, componentes; rodapé com Configurações e perfil), barra superior com trilha e busca global
  (Ctrl+K). No celular o menu vira gaveta e há abas embaixo.
- Configurações sempre mostra "Minha conta"; organização, projeto e quadro aparecem para quem
  administra o escopo.
- Filtros do quadro e da lista vivem na URL (link compartilhável). Com filtro ativo o quadro não
  permite arrastar, porque a posição seria calculada sobre uma lista parcial.
- Ids vindos da rota só são usados se forem UUID, e o cliente HTTP recusa caminhos que o navegador
  normalizaria (`..`, barras codificadas, caracteres de controle): um link forjado não desvia uma
  requisição autenticada para outro endpoint.

- O token de acesso vive em memória; ao recarregar, a SPA renova a sessão pelo cookie. Renovações
  simultâneas são deduplicadas.
- Mover cartão é otimista: a tela muda na hora e volta atrás se a API recusar.
- O quadro lembra o último quadro aberto por projeto (`localStorage`).
- Teclado: Enter abre o cartão, espaço pega para mover, setas movem, Esc cancela. Criação rápida: Enter
  salva e mantém o foco.
- Leitores veem o quadro em modo somente leitura.
