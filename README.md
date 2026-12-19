<p align="center">
  <img src="https://raw.githubusercontent.com/devEduLucas/CifraWealth_FrontEnd/main/public/logo-symbol.svg" alt="Símbolo do CifraWealth" width="96" />
</p>

<h1 align="center">CifraWealth · Backend</h1>

<p align="center">
  A API que conecta registros financeiros, objetivos e análises aos clientes do CifraWealth.
</p>

<p align="center">
  <a href="https://github.com/devEduLucas/CifraWealth_FrontEnd">Frontend</a> ·
  <a href="https://github.com/devEduLucas/CifraWealth_Mobile">Aplicativo</a> ·
  <a href="docs/CifraWealth_Documentacao.docx">Documentação do projeto</a> ·
  <a href="https://cifrawealth-backend.onrender.com/api/health">Health check publicado</a>
</p>

[![Backend CI](https://github.com/devEduLucas/CifraWealth_BackEnd/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/devEduLucas/CifraWealth_BackEnd/actions/workflows/ci.yml)

Backend do **CifraWealth**, projeto acadêmico de conclusão de curso desenvolvido no SENAI. A API atende à aplicação web, ao aplicativo mobile e às integrações autorizadas, concentrando autenticação, regras financeiras e persistência no MySQL.

## Navegação

- [Visão geral](#visão-geral)
- [Tecnologias e arquitetura](#tecnologias-e-arquitetura)
- [Executar localmente](#executar-localmente)
- [Configuração](#configuração)
- [Banco e migrações](#banco-e-migrações)
- [API e contratos](#api-e-contratos)
- [Regras financeiras](#regras-financeiras)
- [Autenticação e segurança](#autenticação-e-segurança)
- [Comandos e testes](#comandos-e-testes)
- [Docker](#docker)
- [Publicação e operação](#publicação-e-operação)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Solução de problemas](#solução-de-problemas)
- [Documentação e contribuição](#documentação-e-contribuição)

## Visão geral

| Módulo | Responsabilidade |
| --- | --- |
| Conta e acesso | Cadastro, confirmação de e-mail, login por senha/Google, recuperação e renovação de sessões mobile. |
| Perfil | Nome, avatar, capa e exclusão da conta com confirmação de identidade. |
| Transações | Receitas/despesas, categorias, situação, filtros, histórico paginado e idempotência em lançamentos rápidos. |
| Categorias | Classificações por conta, personalização, análise de uso e proteção do histórico. |
| Metas | Objetivos, progresso, aportes, ajustes, retiradas e controle de concorrência. |
| Dashboard e relatórios | Indicadores realizados, evolução, comparação de períodos, distribuição e detalhamento. |
| Extratos | Importação manual de OFX, CSV e PDF com texto, com identificação de duplicatas. |
| Widgets e voz | Sessões restritas, favoritos e lançamentos confirmados pelo cliente Android. |
| MCP | OAuth com PKCE e ferramentas autorizadas para categorias, transações e resumos. |

O sistema organiza informações financeiras. A importação depende de arquivos fornecidos pelo usuário; a API não se conecta a bancos por Open Finance, executa pagamentos, faz transferências ou realiza investimentos.

## Tecnologias e arquitetura

| Área | Tecnologias |
| --- | --- |
| Servidor | Node.js 22, TypeScript e Express 5. |
| Dados | MySQL, Prisma 6, SQL e migrações versionadas. |
| Validação | Zod 4. |
| Identidade | bcrypt, JWT, Google Auth Library e OAuth/PKCE na integração MCP. |
| Proteções HTTP | Helmet, CORS e express-rate-limit. |
| Serviços | Brevo por HTTPS e PDF.js para leitura de extratos PDF. |
| Qualidade | Node.js Test Runner, TypeScript e Playwright no repositório web. |
| Infraestrutura | Docker, Docker Compose e GitHub Actions; publicação documentada no Render. |

Consulte as versões e os scripts no [package.json](package.json).

```mermaid
flowchart LR
    W["Web React"] --> A["API Express"]
    M["Aplicativo mobile"] --> A
    C["Cliente MCP autorizado"] --> A
    A --> P["Prisma"]
    P --> D[("MySQL")]
    A --> E["Brevo"]
```

A API recebe a solicitação, verifica identidade e dados, aplica regras nos serviços e consulta os repositórios. O cliente não acessa diretamente o banco.

## Executar localmente

### Pré-requisitos

- Node.js **22.18 ou superior**, com npm; a CI e o Dockerfile utilizam a linha 22.
- MySQL; a configuração Docker e a CI utilizam **MySQL 8.0**.
- Git.
- Conta e remetente validados na Brevo para testar cadastro/recuperação com mensagens reais. Credenciais Google são opcionais.

### Instalação

Os comandos abaixo podem ser executados no PowerShell ou em um terminal compatível com Bash.

```bash
git clone https://github.com/devEduLucas/CifraWealth_BackEnd.git
cd CifraWealth_BackEnd
cp .env.example .env
```

Crie um banco MySQL vazio e configure seu nome, usuário e senha em `DATABASE_URL`. Por exemplo, para um ambiente novo:

```sql
CREATE DATABASE cifrawealth
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

Edite o `.env` conforme a [configuração](#configuração), antes de instalar as dependências. Em seguida:

```bash
npm ci
npm run prisma:migrate
npm run dev
```

O `postinstall` de `npm ci` gera o cliente Prisma; a migração cria/atualiza as tabelas do banco configurado. A API utiliza **http://localhost:3000/api** por padrão.

Abra `http://localhost:3000/api/health`. A resposta esperada é:

```json
{ "status": "ok" }
```

Essa rota verifica a resposta do servidor, sem consultar o MySQL. Complete a conferência com login e leitura de dados de uma conta de teste.

Para executar a aplicação completa, siga também o [README do frontend](https://github.com/devEduLucas/CifraWealth_FrontEnd).

## Configuração

Referência completa de valores de exemplo: [.env.example](.env.example). Reinicie a API após alterar o ambiente.

### API, banco e identidade

| Variável | Finalidade / padrão |
| --- | --- |
| `DATABASE_URL` | Obrigatória. Conexão MySQL, por exemplo `mysql://USUARIO:SENHA@localhost:3306/cifrawealth`. |
| `JWT_SECRET` | Obrigatória. Segredo aleatório com pelo menos 32 caracteres. |
| `CORS_ORIGIN` | Obrigatória. Origem exata do cliente web, incluindo protocolo e porta; localmente, `http://localhost:5173`. |
| `NODE_ENV` | `development`, `test` ou `production`; padrão `development`. |
| `PORT` | Porta HTTP; padrão `3000`. |
| `JWT_EXPIRES_IN` | Validade do JWT web; padrão do código `15d`. |
| `TRUST_PROXY` | Padrão `false`. Em proxy reverso, exige topologia verificada; veja [Publicação e operação](#publicação-e-operação). |
| `GOOGLE_CLIENT_ID` | IDs de clientes Google aceitos pelo servidor; opcional para o login por senha. |
| `GOOGLE_VERIFY_TIMEOUT_MS` | Limite da verificação Google; padrão `5000` ms. |
| `SLOW_REQUEST_MS` / `SLOW_QUERY_MS` | Limiares de logs operacionais; padrões `500` / `250` ms. |

Codifique caracteres especiais da senha ao montar a URL MySQL. O nome do banco precisa coincidir com o banco criado; a porta local também deve corresponder à instalação utilizada.

Para gerar um segredo, execute o comando abaixo. Gere um valor independente para cada finalidade:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### Envio de e-mail

| Variável | Finalidade |
| --- | --- |
| `FRONTEND_URL` | URL base do site usada nos links de confirmação/recuperação. |
| `EMAIL_VERIFICATION_SECRET` | Segredo com pelo menos 32 caracteres, diferente de `JWT_SECRET`. |
| `BREVO_API_KEY` | Chave da API Brevo, mantida no servidor. |
| `BREVO_SENDER_EMAIL` | Remetente validado no provedor. |
| `BREVO_SENDER_NAME` | Nome exibido; padrão `Cifra Wealth`. |
| `BREVO_TIMEOUT_MS` | Espera máxima; padrão `10000` ms. |
| `BREVO_API_URL` | Endpoint oficial por padrão; alterável para o mock local dos testes. |

O envio utiliza a **API HTTPS da Brevo**. A configuração SMTP/Gmail da versão antiga não é utilizada. Sem configuração completa, cadastro, reenvio e recuperação informam indisponibilidade; o backend não substitui silenciosamente o envio por uma simulação.

### Integração MCP

`MCP_SERVER_URL` identifica a origem pública do servidor. `GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN` é o token real fornecido pelo Google Connected Console. Configuração, consentimento e homologação estão no [guia MCP](docs/gemini-connected-app-mcp.md). A existência das rotas não publica automaticamente a integração no Gemini.

## Banco e migrações

O [schema Prisma](prisma/schema.prisma) é a referência do modelo. Os grupos centrais são `usuarios`, `categorias`, `transacoes` e `metas_financeiras`, acompanhados por tabelas de sessões, widgets e OAuth.

- Valores monetários são persistidos como `Decimal`; os cálculos de relatórios somam centavos.
- Usuários possuem seus registros; relações e restrições protegem vínculos e unicidade.
- Alterações críticas utilizam transações; mudanças de saldo/objetivo de metas compartilham bloqueio de linha.
- O histórico paginado calcula página e totais em uma mesma transação de leitura.
- O cliente em `src/generated/prisma` é gerado. Edite o schema e as migrações, não os arquivos do cliente manualmente.

### Atualizar uma instalação existente

```bash
npm ci
npx prisma migrate status
npm run prisma:migrate
```

No Windows, pare a API se ela estiver bloqueando a DLL do cliente durante a instalação/geração. Para gerar novamente após alterar o schema:

```bash
npm run prisma:generate
```

Mudanças locais em arquivos gerados podem refletir caminhos do ambiente; revise esse diff separadamente antes de commitar.

Um banco criado pelo SQL legado exige comparação prévia com o schema e avaliação de baseline. Somente quando a base equivaler à migração inicial, registre-a com `npx prisma migrate resolve --applied 20260803104637_init` antes de continuar. Não aplique baseline indiscriminadamente nem utilize `migrate reset` para atualizar dados que devem ser preservados.

## API e contratos

As rotas de negócio usam o prefixo `/api`. Requisições protegidas recebem `Authorization: Bearer <token>`. Os fluxos públicos de autenticação e os clientes MCP/widget têm regras próprias.

| Base | Principais operações |
| --- | --- |
| `/api/health` | Resposta de saúde do processo. |
| `/api/users` | Cadastro, confirmação/reenvio, consulta/edição de perfil e exclusão da conta. |
| `/api/auth` | Login, Google, recuperação/redefinição e renovação/revogação mobile. |
| `/api/transactions` | Consulta, criação, edição e exclusão de movimentações. |
| `/api/categories` | Gerenciamento e análise de categorias da conta. |
| `/api/goals` | Objetivos e operações de aporte, ajuste e retirada. |
| `/api/dashboard` | Indicadores financeiros realizados. |
| `/api/reports` | Relatórios mensais e detalhados por período. |
| `/api/bank-statements` | Importação manual de extratos. |
| `/api/widgets` | Sessões, favoritos e operações restritas do widget. |
| `/api/mcp` | Ferramentas MCP para clientes autorizados. |

Os contratos efetivos estão nas [rotas](src/routes) e nos [tipos/validações](src/types). Os metadados de autorização OAuth/MCP também são publicadas em rotas `/.well-known`, conforme o guia da integração.

### Consultas de histórico

```http
GET /api/transactions?view=page&pageNumber=1&pageSize=20
GET /api/categories?view=usage&start=2026-01-01&end=2026-01-31
```

- `view=page` retorna `items`, `total`, `page`, `pageSize`, `hasHistory` e `summary`.
- Os filtros aceitos são `kind`, `state`, `category`, `search`, `start`, `end` e `order`; `state` admite `confirmada`, `pendente` e `prevista`, e `order` admite `newest` e `oldest`.
- `pageSize` aceita 1–100, com padrão 20. Os totais representam toda a seleção, não apenas a página.
- `view=usage` retorna `items` com `id_categoria`, `amount`, `count` e `historyCount`.
- Sem essas visualizações, os contratos anteriores de transações/categorias continuam retornando arrays para compatibilidade com os clientes existentes.

### Lançamentos rápidos, extratos e MCP

O cabeçalho `Idempotency-Key` permite reutilizar a mesma ação em novas tentativas: mesma chave/conteúdo retorna o registro existente; conteúdo diferente retorna conflito. Veja [idempotência](docs/quick-entry-idempotency.md).

A importação aceita OFX, CSV e PDF com texto, com limites de 2 MB, 5.000 movimentações e até 100 páginas por PDF. PDFs escaneados ou protegidos por senha não são suportados. Esse limite de quantidade não é um resultado de benchmark. Consulte [importação de extratos](docs/bank-statement-import.md).

O MCP oferece cinco ferramentas: consultar/criar categorias, registrar transações, consultar transações filtradas e obter resumos. Escritas exigem confirmação explícita e operações são limitadas à conta autorizada. Detalhes em [publicação e contrato MCP](docs/gemini-connected-app-mcp.md).

## Regras financeiras

- **Realizado:** receitas menos despesas confirmadas até hoje. Pendências e datas futuras ficam separadas.
- **Períodos:** relatórios usam datas inclusivas e intervalo válido de até cinco anos; o corte de realizado não antecipa valores futuros.
- **Comparações:** o intervalo anterior tem a mesma duração; base zero não produz percentual de variação.
- **Categorias:** pertencem ao usuário e ao tipo receita/despesa; vínculos com transações impedem exclusão e mudança de tipo.
- **Metas:** o valor guardado acompanha uma reserva manual. Não transfere dinheiro nem cria lançamento financeiro; aporte, ajuste e retirada recalculam progresso e situação.
- **Retiradas:** não podem exceder a reserva; operações em metas canceladas exigem reativação.
- **Exportações:** PDF/CSV são gerados pelo frontend com os dados do relatório; a ocultação visual não remove valores dos arquivos.
- **Posição das metas:** o relatório apresenta o estado atual das reservas, independentemente do período selecionado.

## Autenticação e segurança

### Conta e confirmação

O cadastro por e-mail inicia uma conta pendente. A confirmação exige link válido e a senha correspondente àquela tentativa. O link tem validade de 24 horas; reenviar/substituir uma tentativa pendente respeita o intervalo de um minuto e invalida credenciais anteriores conforme o fluxo.

A recuperação fornece resposta genérica e link de uma hora, com uso único. Redefinir a senha invalida sessões anteriores. Senhas aceitam pelo menos oito caracteres e até 72 bytes e são armazenadas como hash bcrypt.

### Tipos de sessão

| Cliente | Comportamento atual |
| --- | --- |
| Web | JWT com validade configurável em `JWT_EXPIRES_IN`; credenciais atuais são verificadas pelo servidor. |
| Mobile | Access token de 15 minutos; refresh com inatividade de 30 dias e limite absoluto de 180 dias, enviado para `/api/auth/refresh`. |
| Widget | Novas sessões persistem com `expires_at = null` até revogação/invalidação. Sessões legadas ainda respeitam a data de expiração armazenada. |
| MCP | Sessão OAuth própria, com escopo e renovação específicos da integração. |

O timeout web de 30 minutos descrito na matriz de requisitos é diferente desses prazos e permanece pendente de implementação. A regra atual do widget está em [widget.repository.ts](src/repositories/widget.repository.ts) e [widgetSession.ts](src/utils/widgetSession.ts); considere esta tabela ao consultar guias que descrevem o prazo anterior de 30 dias.

### Perfil, dados e proteções

Nome, avatar e capa podem ser editados; o e-mail é de consulta no perfil. O backend aceita imagens JPEG, PNG ou WebP com assinatura validada e limite de 200 KB por imagem; o cliente web prepara o arquivo antes do envio.

Excluir a conta exige senha ou nova confirmação Google com desafio vinculado à conta. A remoção dos registros associados ocorre somente após a confirmação válida.

Helmet, limites de solicitações, validações e isolamento por usuário complementam a proteção. Credenciais, URLs completas de conexão, corpos sensíveis e tokens não devem ser publicados. As verificações implementadas não constituem garantia de segurança absoluta.

## Comandos e testes

| Comando | Finalidade |
| --- | --- |
| `npm run dev` | Desenvolvimento com recarga por tsx. |
| `npm run build` | Compilação TypeScript em `dist/`. |
| `npm start` | Execução de `dist/server.js`. |
| `npm run typecheck` | Verificação dos tipos do código. |
| `npm run typecheck:tests` | Verificação dos tipos dos testes. |
| `npm test` | Testes unitários/de contrato sem banco ou envio externo de e-mail. |
| `npm run test:integration` | Integração geral da API com MySQL local e contas temporárias. |
| `npm run test:mcp:integration` | Integração MCP com MySQL local. |
| `npm run prisma:generate` | Geração do cliente Prisma. |
| `npm run prisma:migrate` | Aplicação das migrações versionadas. |
| `npm run demo:seed` | Planejamento da carga de histórico fictício; gravar exige opção explícita. |

Para integração, utilize banco **local dedicado a testes**, dependências instaladas e migrações aplicadas. Os testes removem as contas temporárias criadas por eles; os fluxos de mensagem utilizam um mock HTTP local da Brevo. Os testes de interface ficam no [frontend](https://github.com/devEduLucas/CifraWealth_FrontEnd).

A [CI](.github/workflows/ci.yml) utiliza Node.js 22 e MySQL 8 isolado: instala dependências, aplica migrações, executa testes unitários/de contrato, integração de autenticação/widgets e MCP, checagens de tipos e build. A suíte geral `test:integration` continua disponível separadamente.

Os roteiros de carga com k6 estão em [desempenho e testes de carga](docs/performance-and-load-testing.md). Execute-os em homologação isolada, registrando ambiente, volume e resultados; sua presença no repositório não comprova capacidade ou disponibilidade.

## Docker

O [Dockerfile](Dockerfile) gera uma imagem em duas etapas com Node.js 22. O [compose.yaml](compose.yaml) reúne MySQL, migrações, API e frontend.

Antes de iniciar:

1. Configure no `.env` também `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` e `MYSQL_ROOT_PASSWORD` com os valores do ambiente local.
2. Confira `services.frontend.build.context`. O arquivo atual utiliza `../../FrontEnd/CifraWealth_FrontEnd`; para repositórios como pastas irmãs, ajuste o contexto local para `../CifraWealth_FrontEnd`.
3. Mantenha os segredos da API e a configuração de e-mail/Google conforme as funcionalidades utilizadas.

```bash
docker compose build backend frontend
docker compose up -d
docker compose logs -f backend
```

| Serviço | Acesso pelo computador |
| --- | --- |
| Frontend | `http://localhost:8080` |
| API | `http://localhost:3000/api` |
| MySQL | `localhost:3307`; entre contêineres, `mysql:3306`. |

No modo Compose, a origem web é `http://localhost:8080`. O MySQL persiste no volume `mysql_data` e o serviço de migração precede a API. Se usar somente esse MySQL com a API executada fora do Docker, configure a porta `3307` na `DATABASE_URL` local.

## Publicação e operação

A API possui endereço documentado no Render: `https://cifrawealth-backend.onrender.com/api`. O Dockerfile também permite disponibilização em infraestrutura compatível; a presença dessa configuração não identifica o provedor do MySQL publicado.

### Checklist de publicação

1. Configure as variáveis no serviço de hospedagem; use credenciais próprias e origens HTTPS.
2. Instale com `npm ci`, aplique `npm run prisma:migrate` no fluxo controlado do ambiente e compile com `npm run build`.
3. Utilize `npm start` para iniciar a API e confirme a porta fornecida pela plataforma.
4. Alinhe `CORS_ORIGIN` / `FRONTEND_URL` com o site e os IDs Google com os clientes utilizados.
5. Valide `/api/health`, login e leitura de registros de uma conta de teste. Saúde do processo não comprova saúde do banco.
6. Acompanhe erros, tempos de resposta e o resultado das migrações antes de liberar a versão.

Atrás de proxy, mantenha `TRUST_PROXY=false` apenas para acesso direto; configure saltos ou IPs/CIDRs depois de verificar a topologia real. `true`, curingas e redes `/0` são rejeitados. Confirme também limites independentes por cliente e resistência a cabeçalhos de IP forjados. Não copie um número de saltos apenas por utilizar Render.

Os logs `HTTP_PERF`, `AUTH_PERF` e `DB_PERF` ajudam a investigar lentidão. O [workflow periódico](.github/workflows/render-keepalive.yml) consulta a rota de saúde aproximadamente a cada cinco minutos; ele não substitui monitoramento, backup ou garantia de disponibilidade.

## Estrutura do repositório

```text
src/
├── config/        # Ambiente, CORS, JWT e proxy
├── controllers/   # Entrada HTTP
├── middlewares/   # Autenticação, validação e erros
├── routes/        # Endpoints
├── services/      # Regras de negócio e integrações
├── repositories/  # Consultas e persistência
├── types/         # Contratos e schemas de validação
├── utils/         # Datas, valores, tokens e auxiliares
├── lib/           # Cliente Prisma e infraestrutura
└── generated/     # Cliente gerado pelo Prisma
prisma/            # Schema, migrações e seed
test/              # Testes unitários e de integração
docs/              # Documentação funcional e operacional
scripts/           # Preparação da conta de demonstração
load-tests/        # Cenários k6
```

## Solução de problemas

| Sintoma | O que conferir |
| --- | --- |
| API não inicia | Variáveis obrigatórias e tamanho do `JWT_SECRET`. |
| Login ou leitura retorna erro interno | Logs da API, conexão MySQL, migrações aplicadas e cliente Prisma correspondente ao schema. |
| Cadastro/recuperação indisponível | Brevo, remetente validado, `FRONTEND_URL` e segredo de confirmação. |
| Brevo retorna 401 | Chave da API no ambiente correto e reinício/publicação após a alteração. |
| Mensagem aceita, mas não recebida | Estado de entrega no provedor e caixa de entrada/spam; aceitação HTTP não comprova entrega final. |
| Browser bloqueia a chamada | Origem exata em `CORS_ORIGIN` e URL da API no cliente. |
| Erro de geração do Prisma no Windows | Processo local usando a DLL; pare a API antes de gerar novamente. |
| Widget antigo deixou de autenticar | Data de expiração da sessão legada; recrie a sessão pelo aplicativo atualizado. |
| Dados locais não aparecem na Vercel | API configurada no frontend e conta preparada no ambiente publicado. |

## Documentação e contribuição

| Assunto | Referência |
| --- | --- |
| Requisitos, arquitetura e matriz de validação | [Documentação consolidada em Word](docs/CifraWealth_Documentacao.docx), com versão própria. |
| Preparar conta fictícia e apresentação | [Demonstração](docs/demonstracao.md). |
| Importar arquivos | [Extratos OFX, CSV e PDF](docs/bank-statement-import.md). |
| Retentativas de criação | [Idempotência](docs/quick-entry-idempotency.md). |
| Favoritos e tarefas Android | [Widgets](docs/widget-favorites-background-entry.md); vigência atual na tabela de sessões deste README. |
| Lançamento por voz | [Voz pelo widget](docs/android-voice-widget.md). |
| Configuração e homologação Gemini | [Connected App MCP](docs/gemini-connected-app-mcp.md). |
| Contexto adicional da integração | [Gemini Connected App](docs/gemini-connected-app.md). |
| Medições e carga | [Desempenho](docs/performance-and-load-testing.md). |

A documentação de requisitos registra também pendências e limites de validação; não representa aprovação automática de todos os cenários. Backups, rastreabilidade financeira, medições e compatibilidade precisam das evidências próprias de aceite.

Para contribuir, atualize `main`, abra uma branch, explique o problema e a verificação realizada e envie uma PR. Mudanças de comportamento devem atualizar contratos, testes e documentação correspondente. Revise arquivos gerados separadamente e mantenha credenciais fora dos commits.

## Integração opcional com HookTrace

Quando `HOOKTRACE_CAPTURE_URL` está configurada, o backend encaminha ao [HookTrace](https://github.com/devEduLucas/HookTrace_Backend) um resumo de cada requisição processada pelo middleware `/api`. Isso permite visualizar chamadas da aplicação web, do aplicativo mobile e de clientes de API no histórico **Events** do HookTrace.

1. No painel do HookTrace, crie um endpoint de captura e copie a `captureUrl` exibida na criação.
2. Configure essa URL como `HOOKTRACE_CAPTURE_URL` no ambiente do backend CifraWealth. A URL contém o token de captura: não a versione no Git, não a coloque no frontend e não a compartilhe em logs.
3. Após a publicação/reinicialização do backend, use o CifraWealth normalmente e abra **Events** no HookTrace para inspecionar os registros recebidos.

Cada evento contém o nome `http.request.completed`, a origem, o horário e um resumo com método HTTP, rota, status e duração em milissegundos. **O corpo original, headers, cookies, senhas, JWT e dados financeiros não são encaminhados.** Requisições OPTIONS e health checks são ignorados para evitar ruído.

O HookTrace mostrará o `POST` de captura recebido do servidor CifraWealth; os detalhes no corpo identificam a requisição original observada pelo middleware. Portanto, isso é uma trilha resumida de atividade HTTP, não uma cópia integral da chamada original. A integração fica desativada quando a variável está vazia. O envio é assíncrono, possui timeout de 2,5 segundos e não bloqueia nem desfaz a resposta da API quando o HookTrace está indisponível.
