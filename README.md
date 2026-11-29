# CifraWealth API

API Express 5, TypeScript, Prisma e MySQL. A estrutura separa rotas, controllers, validações, serviços e repositórios. Autenticação JWT protege transações, metas, categorias e relatórios.

## Documentação e validação final

[CifraWealth — Documentação do projeto](docs/CifraWealth_Documentacao.docx) reúne escopo, requisitos, regras de negócio, planejamento, arquitetura e a matriz de implementação/validação na seção 19. A versão 1.2 foi revisada com o frontend e o backend atualizados em 29/11/2026, incluindo o contexto da API compartilhada com mobile, widgets, importação manual de extratos e MCP.

O documento distingue comportamento implementado de requisito homologado. Permanecem pendentes o timeout web de 30 minutos, a complementação de backup/rastreabilidade financeira e evidências para as metas de desempenho, disponibilidade e compatibilidade. Roteiros de carga, logs operacionais e sessões mobile não comprovam esses requisitos por si sós. A mudança documental não acrescenta migrações ou altera os contratos da API.

## Consultas de histórico para o site

As consultas anteriores `GET /api/transactions` e `GET /api/categories` continuam retornando arrays, inclusive os filtros e a paginação já usados pelo app.

- `GET /api/transactions?view=page`: retorna `{ items, total, page, pageSize, hasHistory, summary }`. Aceita `pageNumber` (a partir de 1), `pageSize` (1–100, padrão 20), `kind` (receita/despesa), `state` (confirmada/pendente/prevista), `category`, `search`, `start`, `end` e `order` (newest/oldest). As datas são `YYYY-MM-DD`. Os totais consideram toda a seleção, independentemente da página. Datas futuras ficam em previstas, sem entrar no resultado confirmado; a busca por descrição e categoria usa a collation sem distinção de acentos do schema.
- `GET /api/categories?view=usage&start=YYYY-MM-DD&end=YYYY-MM-DD`: retorna `{ items: [{ id_categoria, amount, count, historyCount }] }`. Os dois limites são opcionais. Valor/contagem do período consideram somente registros confirmados até hoje; a contagem histórica inclui os vínculos de qualquer data/situação para preservar a proteção de exclusão.

As consultas exigem autenticação, restringem todos os dados à conta autenticada e não precisam de migração do banco. `test/historyQuery.integration.ts` verifica o contrato no MySQL local usando contas temporárias próprias. Para publicar a melhoria de desempenho, atualize o backend junto do frontend; clientes antigos continuam usando os contratos anteriores.

## Executar

1. Configure um banco MySQL e copie .env.example para .env, preenchendo DATABASE_URL e um JWT_SECRET aleatório. GOOGLE_CLIENT_ID é opcional e habilita o login com Google.
2. Execute npm install, npm run prisma:migrate e npm run dev.
3. A API local usa http://localhost:3000/api; o frontend usa http://localhost:5173. CORS_ORIGIN e FRONTEND_URL devem apontar para a URL do frontend. Em produção, npm run build e npm start.

Nunca publique o arquivo .env. O repositório inclui apenas valores de exemplo.

O cliente em src/generated/prisma é gerado no postinstall. Ele ainda é versionado e pode apresentar diferenças de caminhos locais após npm install; revise o diff antes de commitar. Se o Windows impedir a substituição da DLL durante prisma generate, pare a instância local da API que está usando o Prisma e execute npm run prisma:generate novamente.

## Histórico para apresentação

O comando `npm run demo:seed -- --api https://seu-backend/api` mostra o plano sem gravar. Adicionar `--email conta@exemplo.com --apply` solicita a senha de forma oculta e adiciona o histórico fictício somente à conta autenticada, preservando seus registros. Veja [o roteiro de demonstração e publicação](docs/demonstracao.md) para preparar a conta usada pela Vercel. Não confundir com o seed de categorias do Prisma.

## Cadastro e confirmação de e-mail

- O envio usa a API HTTPS da Brevo. Preencha BREVO_API_KEY com a chave de API e BREVO_SENDER_EMAIL com um remetente validado na sua conta Brevo; BREVO_SENDER_NAME define o nome exibido. A configuração de SMTP/Gmail da versão anterior não é usada.
- Configure FRONTEND_URL e EMAIL_VERIFICATION_SECRET com um segredo aleatório de pelo menos 32 caracteres, diferente de JWT_SECRET. Para gerar cada segredo, execute `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` e guarde o resultado somente no .env.
- Sem configuração completa de envio, cadastro, reenvio e recuperação de senha retornam 503, inclusive no desenvolvimento. Links e tokens não são exibidos nos logs. A simulação existe somente nos testes locais; login por senha de contas já confirmadas e login Google não dependem de envio de e-mails.
- BREVO_TIMEOUT_MS limita a espera pelo provedor (padrão 10000 ms, entre 100 e 30000). Falhas e timeout retornam 502. BREVO_API_URL usa o endpoint oficial por padrão e permite apontar os testes para um mock HTTP local.
- POST /api/users/register recebe fullName, email e password, cria uma conta pendente e retorna email/message. O link recebido abre /verify-email; para ativar, informe a mesma senha daquela tentativa.
- POST /api/users/verify-email exige token e password. O token dura 24 horas, é vinculado às credenciais e não serve para acessar a API. Links de versões anteriores devem ser reenviados após esta atualização.
- Repetir um cadastro pendente após um minuto atualiza suas credenciais e invalida o link anterior. Durante esse minuto, o servidor retorna 429 sem alterar a senha. Confirmar exige tanto o link quanto a senha correspondente.
- POST /api/users/resend-verification recebe email e respeita o intervalo de um minuto. A resposta é genérica; contas confirmadas não recebem novo link.
- Falha no envio remove somente a tentativa ainda pendente e correspondente àquela senha, preservando contas ativadas ou atualizadas durante o envio. Tokens e links completos não são escritos nos logs.

## Recuperação de senha e sessões

- POST /api/auth/forgot-password recebe email. Para contas ausentes ou exclusivas do Google, a resposta é genérica. Contas com senha recebem um link de recuperação com validade de uma hora quando o provedor está configurado.
- POST /api/auth/reset-password recebe token e password. A atualização condicional permite usar o link uma única vez, inclusive em requisições simultâneas. A senha segue os limites de 8 caracteres e 72 bytes.
- Recuperação limita solicitações a 10 por hora por IP; redefinição permite até 30 tentativas por 15 minutos por IP.
- Sessões são vinculadas por HMAC às credenciais atuais. Trocar a senha invalida os tokens anteriores. O login web emite o JWT configurado em `JWT_EXPIRES_IN`; o padrão do código atual é `15d`, sujeito à configuração do ambiente.
- Clientes que enviam `client: "mobile"` no login recebem sessão com access token de 15 minutos e refresh token com limite de inatividade de 30 dias e absoluto de 180 dias. `/api/auth/refresh` renova e `/api/auth/logout` revoga a sessão. Esse fluxo usa `auth_sessions` e a migração `20261129193000_mobile_auth_sessions`; não equivale ao timeout web de 30 minutos descrito nos requisitos.

Reinicie o backend após alterar o .env. Em produção, use as URLs HTTPS do ambiente em CORS_ORIGIN/FRONTEND_URL e configure o frontend com a URL pública desta API.

## Proxy reverso e limites de tentativas

`TRUST_PROXY=false` é o padrão para acesso direto, inclusive no desenvolvimento. Atrás de um proxy, configure explicitamente o número de saltos até a API ou uma lista de IPs/CIDRs dos proxies confiáveis. Exemplos de sintaxe: `TRUST_PROXY=2` ou `TRUST_PROXY=127.0.0.1/32,::1/128`. Esses valores são ilustrativos; não representam a infraestrutura do Render. `true`, curingas e redes `/0` são rejeitados ao iniciar a aplicação.

A seleção do IP segue a configuração do [Express para proxies](https://expressjs.com/en/guide/behind-proxies/). Uma contagem só é adequada quando todos os caminhos de acesso têm a quantidade de saltos esperada; um caminho mais curto pode permitir falsificar o IP. Uma lista deve conter somente os proxies realmente controlados ou verificados. Cabeçalhos fornecidos pelo cliente não devem ser considerados confiáveis por conta própria.

No Render, o tráfego público passa por proxies e o IP do socket pode ser o do intermediário, conforme a [orientação oficial sobre IP do cliente](https://render.com/articles/how-render-handles-ddos-attacks). O responsável pelo deployment deve verificar a cadeia efetiva, inclusive domínio público, CDN ou proxy adicional, antes de preencher a variável. Não presuma um único salto.

Em homologação, compare o IP resolvido pelo Express com o IP de clientes conhecidos, confira a cadeia recebida e teste endereços forjados à esquerda do `X-Forwarded-For`. Confirme que clientes diferentes têm limites independentes e que trocar um cabeçalho não reinicia o limite do mesmo cliente. Remova qualquer diagnóstico temporário depois da verificação. A biblioteca documenta esse procedimento em [diagnóstico de proxy e limitador global](https://express-rate-limit.mintlify.app/guides/troubleshooting-proxy-issues). Esta atualização não cria uma rota pública de diagnóstico nem altera o `.env` de nenhum ambiente; a configuração requer reinício ou novo deployment.

## Banco existente

Para um banco criado pelo SQL antigo que já contém usuarios, categorias, transacoes e metas_financeiras, confira a compatibilidade das tabelas e registre a base com npx prisma migrate resolve --applied 20260803104637_init antes de npm run prisma:migrate. Não use reset para atualizar um banco com dados.

As migrations compatibilizam senha opcional/identificador Google e tornam as categorias próprias de cada usuário. A migration 20261008120000_categorias_por_usuario copia categorias iniciais, recategoriza transações e remove os registros compartilhados. Cada nova conta recebe suas categorias iniciais, editáveis e removíveis quando não possuem transações.

A migration 20261012150000_email_verification_backfill mantém o acesso das contas anteriores à ativação da verificação. Aplique migrations antes de iniciar a nova versão; contas criadas depois precisam confirmar o e-mail. Confira cada ambiente com `npx prisma migrate status`, em vez de assumir que seu banco já está atualizado.

## Sprint 5

- POST /api/goals: cria meta, com objetivo positivo e até duas casas decimais.
- GET /api/goals e GET /api/goals/:id: metas somente do usuário autenticado.
- PUT /api/goals/:id: edita; descricao, data_inicio e data_fim aceitam null para remover valores opcionais. O status é recalculado ao alterar o objetivo.
- POST /api/goals/:id/contribute: recebe valor, soma à reserva e conclui a meta ao atingir o objetivo. Usa transação e bloqueio da linha no MySQL para preservar aportes simultâneos. Metas canceladas não aceitam aportes.
- DELETE /api/goals/:id: exclui somente a meta do usuário autenticado.
- GET /api/reports/detailed?data_inicio=2026-10-05&data_fim=2026-10-25: resumo, comparação anterior, meses, categorias, insights, transações e situação atual das metas. Datas inclusivas, intervalo de até cinco anos e somente transações confirmadas até hoje em `America/Sao_Paulo`. Consulta sempre limitada ao usuário autenticado. Datas finais futuras não antecipam valores realizados: o período solicitado, os meses e a comparação anterior de mesma duração são preservados, mas lançamentos futuros são excluídos. Um período inteiramente futuro tem totais zero; a comparação ainda pode ter movimentos já realizados e a situação atual das metas continua disponível.
- GET /api/reports/monthly?ano=2026: compatibilidade com o dashboard, incluindo meses sem movimentos.
- GET /api/transactions?data_inicio=2026-10-05&data_fim=2026-10-25: filtro de transações por datas. A ordenação usa data e identificador decrescentes para manter um desempate estável, inclusive com `limit` e `page`.

A reserva de uma meta é um registro manual do dinheiro já guardado. Não representa transferência bancária nem despesa. Valores monetários são persistidos como Decimal; relatórios somam centavos inteiros.

## Correções da avaliação de usabilidade

- O dashboard considera somente transações confirmadas até a data atual em `America/Sao_Paulo`. Um `data_fim` futuro não antecipa o saldo realizado. O saldo não representa consulta bancária, saldo inicial ou reservas das metas.
- Criação de transação sem `status`: datas futuras começam como `pendente`; demais datas começam como `confirmada`. A interface oferece edição e confirmação de pendências. Lançamentos futuros são identificados como previstos.
- `GET /api/reports/monthly?ano=2026&data_fim=2026-10-18` aceita um corte opcional por data, usado no dashboard. O corte efetivo é a menor data entre o fim informado e hoje; sem o parâmetro, usa hoje. Anos futuros ou cortes anteriores ao início do ano retornam os doze meses zerados. Relatórios personalizados mantêm seu período explícito e seguem o mesmo limite de valores realizados, mesmo quando um lançamento futuro foi marcado como confirmado.
- `POST /api/goals/:id/withdraw` recebe `{ "valor": 100 }`, valida saldo suficiente e registra a retirada com o mesmo bloqueio de linha usado nos aportes. O progresso e a situação são recalculados. `PUT /api/goals/:id` com `valor_atual` corrige o total, incluindo zero; aceita até duas casas decimais. Essas operações não criam despesas ou transferências.
- A migração `20261018230000_unique_user_categories` adiciona unicidade por usuário, nome e tipo. Não exclui, renomeia nem consolida categorias. Se um ambiente já tiver duplicatas, elas precisam ser avaliadas antes da aplicação; o índice falha preservando esses registros.
- Os `overrides` fixam versões corrigidas de `body-parser`, `proxy-addr`, `qs`, `deepmerge-ts` e `uuid`, preservando Prisma 6 e a interface atual de autenticação. `body-parser` 2.4.0 corrige o encerramento do processo por corpos comprimidos malformados descrito em [GHSA-27r3-jxmh-p828](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828). Ao removê-los no futuro, confira as versões transitivas e rode os testes e o audit novamente.
- Falhas de consulta ao banco durante a autenticação seguem para o tratamento de erro interno (500), preservando a sessão para uma nova tentativa. Token inválido, usuário inativo ou credenciais revogadas continuam retornando 401.

Depois de instalar as dependências, aplique `npm run prisma:migrate` antes de iniciar o backend. Para executar `npm run prisma:generate` no Windows, pare o backend primeiro: o processo em execução pode manter a DLL do Prisma bloqueada. Não use `migrate reset` nem restaure arquivos gerados para tentar corrigir esse bloqueio.

## Testes

- npm run typecheck, npm run typecheck:tests e npm run build. A verificação dos testes inclui os arquivos fora de src para detectar referências removidas.
- npm test: cálculos, centavos, datas, períodos vazios, comparações, finalidade dos tokens e invalidação de sessões. Inclui o corte de relatórios em hoje, limites entre UTC e São Paulo, períodos futuros e configuração de proxy. Testes HTTP locais de limite por IP usam corpos inválidos para encerrar antes de consultar o banco; verificam clientes independentes, prefixos forjados e proxies não confiáveis. Não depende do frontend nem acessa banco ou e-mail externo.
- npm run test:integration: API e MySQL local, com contas temporárias e limpeza restrita aos dados dos testes. Cobre categorias por usuário, acesso cruzado, aportes simultâneos, conclusão/reabertura, datas, transações pendentes e relatórios. Também verifica cadastro, confirmação, recuperação, concorrência na redefinição, sessões antigas, limites de requisições e falha/timeout de envio com mock HTTP local da Brevo, sem mensagens para destinatários externos.
- No frontend, npm run test:e2e executa os fluxos no Chrome em desktop e celular.

## Perfil e exclusão de conta

- `GET /api/users/me`: retorna os dados do usuário autenticado, foto, capa e os indicadores `tem_senha` e `acesso_google`. Não retorna hash de senha ou identificador do Google.
- `PATCH /api/users/me`: recebe `fullName` e, opcionalmente, `avatar` e `cover`. Os dois campos de imagem aceitam data URLs base64 de JPEG, PNG ou WebP com assinatura correspondente e até 200 KB cada; `null` remove a imagem. O nome e o sobrenome têm até 50 caracteres cada. Campos como e-mail e identificador de usuário são rejeitados.
- `DELETE /api/users/me`: recebe `{ "password": "senha atual" }`. Confere a senha e remove, em uma transação, os lançamentos, metas, categorias e a conta. Credenciais alteradas durante a confirmação impedem a exclusão. As sessões passam a ser rejeitadas porque o usuário deixa de existir. Tentativas de confirmação têm limite por IP.
- Contas Google podem obter `POST /api/users/me/deletion-challenge`, que retorna um nonce e um `challengeToken` de cinco minutos, vinculado à conta e às credenciais. A interface solicita um novo ID token do Google com esse nonce e envia `{ "googleIdToken": "...", "challengeToken": "..." }` ao DELETE. O servidor valida o ID token com a biblioteca oficial, audience, identidade vinculada e nonce. Token de acesso, recuperação ou confirmação de outra conta não serve como prova de exclusão.

A migração `20261023120000_profile_avatar` amplia `foto_perfil` e adiciona `capa_perfil`, sem remover registros existentes. Em outro ambiente, pare o backend no Windows, execute `npm run prisma:migrate` e `npm run prisma:generate`, e inicie novamente. Nenhuma variável de ambiente nova é necessária; a confirmação Google utiliza os client IDs já usados pelo login.

`npm test` inclui validação das imagens, proteção dos campos do perfil e finalidade/expiração dos tokens de confirmação. `npm run test:integration` também cobre persistência, isolamento, senha incorreta, mudança concorrente de credenciais, exclusão dos dados associados e confirmação Google com o verificador simulado. Os testes criam somente contas temporárias no MySQL local e não enviam e-mails reais.

Referência da validação Google: [verificação de ID tokens no servidor](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).


## Gemini Connected App por MCP

O backend expõe um servidor MCP em `/api/mcp` com OAuth Authorization Code + PKCE e registro dinâmico de clientes. A lista publicada nesta versão contém cinco ferramentas estáticas: consultar categorias, criar categoria, registrar transação, consultar transações filtradas e obter resumo financeiro. As operações de criação exigem confirmação explícita; todas as consultas são limitadas à conta autorizada. A integração não permite transferências, edição/exclusão de dados nem acesso a contas bancárias externas.

Consulte [o guia de publicação do CifraWealth como Connected App MCP](docs/gemini-connected-app-mcp.md) para configurar o Google Connected Console, verificar o domínio, configurar OAuth, sincronizar as ferramentas, criar contas de homologação e solicitar revisão. A variável `GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN` só deve receber o token real gerado no Console; nunca use valor inventado ou o inclua no Git.

A CI executa a suíte de contrato MCP em `npm test` e a suíte específica de integração MCP em MySQL local em `npm run test:mcp:integration`. A suíte de integração geral do projeto continua disponível separadamente em `npm run test:integration`. O teste MCP cria contas temporárias próprias, verifica isolamento entre contas, criação e duplicidade de categorias, idempotência de transações, resumo financeiro e revogação de sessões após mudança de credenciais.

## Voz pelo widget Android

A API oferece endpoints com a sessão restrita do widget para consultar categorias e criar uma movimentação após a confirmação explícita do usuário. O fluxo nativo prefere reconhecimento offline no dispositivo quando disponível; o áudio e a transcrição não são enviados ao backend. Consulte [docs/android-voice-widget.md](docs/android-voice-widget.md).
