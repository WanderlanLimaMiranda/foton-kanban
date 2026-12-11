# foton-kanban

Quadro Kanban para equipes de desenvolvimento, inspirado no Azure Boards.

Hierarquia: **Organização → Projeto (equipe = pessoas vinculadas) → Quadros → Itens de trabalho.**
Uma pessoa existe na organização (componente) e pode estar em vários projetos, com papéis diferentes em cada um.

Itens de trabalho como no Azure Boards (processo Agile): **épico**, **feature**, **história**, **bug**
e **tarefa**. As tarefas são filhas de uma história ou bug e aparecem como lista de tarefas no cartão do
pai, com estado próprio (Novo, Ativo, Fechado), atividade e horas (estimativa original, trabalho
restante, trabalho concluído). A história não tem estimativa própria: soma as horas das tarefas. O bug
tem Pontos de História e horas; feature e épico têm Esforço.

Estado da entrega:

- **Fase 1:** base, autenticação, organizações, projetos com equipe, quadros, itens e quadro com
  arrastar e soltar.
- **Fase 2:** detalhe do item (comentários com menções, anexos, vínculos, histórico, transferência
  entre quadros).
- **Fase 3:** menu lateral, busca (Ctrl+K), configurações de conta, organização, projeto e quadro
  (colunas, raias, cartões e regras de cor, pontos de compromisso e de entrega), filtros, lista de itens
  e descarte de opções do upstream.
- **Tarefas como no Azure Boards:** lista de tarefas no cartão, horas na tarefa e soma no pai.

As fases seguintes estão no prompt v2.

## Requisitos

- Node.js 22 ou mais novo
- Docker com Docker Compose v2

## Subir tudo com Docker

```bash
npm install
npm run setup     # cria o .env com senha do banco e JWT_SECRET aleatórios
npm run up        # constrói e sobe db, api e web (espera os healthchecks)
npm run migrate   # aplica as migrações
```

Abra <http://localhost:8080> (ou a porta de `WEB_PORT`).

O banco começa vazio. Crie a sua conta em `/register` e, na tela inicial, a sua organização: quem a
cria vira admin dela.

Outros comandos: `npm run down`, `npm run logs`.

## Desenvolvimento local (hot reload)

```bash
npm run dev:db    # só o Postgres, em 127.0.0.1:5433
npm run dev:api   # API em http://localhost:3000 (API_PORT)
npm run dev:web   # Vite em http://localhost:5173 (WEB_DEV_PORT), com proxy de /api
```

Rodando fora do Docker, aplique as migrações com `npm run migrate -w @foton/api`.

## Qualidade

```bash
npm run lint
npm run format:check
npm run typecheck
npm test          # testes do pacote compartilhado e da interface (não usam banco)
npm run build
```

A API não tem testes automatizados: o projeto usa um único banco (`kanban`) e não mantém banco de
testes. Mudanças na API são conferidas pelo tipo, pelo lint e manualmente.

## Variáveis de ambiente

Todas em `.env` (veja `.env.example`). `npm run setup` gera os segredos.

| Variável                        | Padrão                    | Uso                                                        |
| ------------------------------- | ------------------------- | ---------------------------------------------------------- |
| `POSTGRES_PASSWORD`             | gerada                    | Senha do Postgres (obrigatória no Compose)                 |
| `DATABASE_URL`                  | `…@localhost:5433/kanban` | Conexão da API fora do Docker                              |
| `JWT_SECRET`                    | gerado                    | Assinatura do token de acesso; mínimo de 32 caracteres     |
| `ACCESS_TOKEN_TTL_SECONDS`      | `900`                     | Validade do token de acesso                                |
| `REFRESH_TOKEN_TTL_DAYS`        | `30`                      | Validade da sessão (cookie de renovação)                   |
| `CORS_ORIGIN`                   | `http://localhost:8080`   | Origem aceita pela API                                     |
| `COOKIE_SECURE`                 | `true`                    | Cookie só em HTTPS; localhost é aceito pelos navegadores   |
| `LOGIN_RATE_LIMIT_PER_MINUTE`   | `10`                      | Tentativas de login por minuto                             |
| `TRUST_PROXY_HOPS`              | `0` (`1` no Compose)      | Quantos proxies confiáveis à frente da API                 |
| `UPLOAD_DIR`                    | `./uploads` (`/app/uploads` no Compose) | Onde os anexos ficam gravados                |
| `LOG_LEVEL`                     | `info`                    | Nível de log do Fastify                                    |
| `WEB_PORT` / `API_PORT` / `WEB_DEV_PORT` | `8080` / `3000` / `5173` | Portas expostas                                  |
| `DB_PORT`                       | `5433`                    | Porta do Postgres no host (só em 127.0.0.1)                |

Em produção a API se recusa a subir com `JWT_SECRET` ausente, curto ou igual ao exemplo.

## Estrutura

```
apps/api         Fastify + Postgres (migrações SQL, rotas e serviços)
apps/web         React + Vite (SPA servida pelo Nginx)
packages/shared  Tipos, esquemas Zod e regras compartilhadas
infra/           Nginx e scripts de inicialização do banco
docs/            Arquitetura e referência da API
```

Mais detalhes em [docs/architecture.md](docs/architecture.md) e [docs/api.md](docs/api.md).
