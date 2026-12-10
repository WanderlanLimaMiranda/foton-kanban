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
                                       └─ work_items ─ links, comentários, anexos, checklist,
                                                       activity_log, column_transitions
```

Decisões do prompt v2 aplicadas:

- O item **não tem campo de estado**: o estado (a fazer, em andamento, concluído) vem da coluna.
- Em coluna dividida, `is_column_done` diz se o item está em "Feito"; um gatilho impede o valor em coluna
  não dividida.
- A chave do item (`KB-12`) usa uma sequência por projeto (`projects.item_seq`).
- Itens podem ser transferidos entre quadros do mesmo projeto; links só entre itens do mesmo projeto e
  gravados em um sentido.
- Todos os tipos de item são aceitos em qualquer quadro.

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
- **WIP**: limite brando registra `wip_exceeded` no histórico e destaca a coluna; limite rígido
  (`wip_hard`) recusa com 422 `wip_limit_reached`. A coluna de destino é travada durante a contagem.
- **Tempos**: cada troca de coluna fecha e abre uma `column_transitions`. `started_at` e `completed_at`
  são gravados na primeira entrada em coluna em andamento e concluída. Servem às métricas das próximas
  fases.
- **Exclusão** é lógica (`deleted_at`) e pode ser desfeita (`POST /items/:id/restore`).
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

## Frontend

- O token de acesso vive em memória; ao recarregar, a SPA renova a sessão pelo cookie. Renovações
  simultâneas são deduplicadas.
- Mover cartão é otimista: a tela muda na hora e volta atrás se a API recusar.
- O quadro lembra o último quadro aberto por projeto (`localStorage`).
- Teclado: Enter abre o cartão, espaço pega para mover, setas movem, Esc cancela. Criação rápida: Enter
  salva e mantém o foco.
- Leitores veem o quadro em modo somente leitura.
