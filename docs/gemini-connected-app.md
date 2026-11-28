# Gemini Connected App — CifraWealth

## Arquitetura

O CifraWealth integra-se ao Gemini por um servidor MCP remoto com Streamable HTTP. Esse é o caminho multiplataforma recomendado pelo Google Connected Apps para Android, iOS e Web. A integração não exige que o aplicativo móvel esteja aberto durante a chamada do MCP.

- Endpoint MCP: `https://cifrawealth-backend.onrender.com/api/mcp`
- OAuth authorization server metadata: `/.well-known/oauth-authorization-server`
- OAuth protected resource metadata: `/.well-known/oauth-protected-resource/api/mcp`
- Consentimento web: `https://cifrawealth.vercel.app/oauth/authorize`

## Variáveis de ambiente

- `MCP_SERVER_URL`: origem HTTPS do backend, sem `/api` e sem `/mcp`. Exemplo: `https://cifrawealth-backend.onrender.com`.
- `FRONTEND_URL`: origem do frontend que hospeda a tela OAuth. Exemplo: `https://cifrawealth.vercel.app`.
- `GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN`: token secreto fornecido pelo Connected Console; mantenha apenas no ambiente do Render. Quando definido, o backend o publica em `/.well-known/google-connected-apps` no formato JSON exigido pelo Google.

O backend possui valores padrão para produção, mas as duas variáveis devem ser confirmadas na configuração do serviço Render antes da publicação. Não coloque segredos de OAuth no frontend nem em arquivos versionados.

## Texto sugerido para o Connected Console

**Nome:** CifraWealth

**Descrição (menos de 30 palavras):**
Registre receitas e despesas por comando de voz, escolhendo categorias da sua conta e confirmando cada lançamento no CifraWealth.

**Capacidades:**
- Registrar despesas por comando de voz no Gemini.
- Registrar receitas em categorias da conta do usuário.
- Consultar categorias disponíveis antes de confirmar um lançamento financeiro.

**Exemplos de prompts:**
- `@CifraWealth registre uma despesa de R$ 32,00 no almoço.`
- `@CifraWealth registre uma receita de R$ 1.500,00 referente a um serviço.`
- `Registre no CifraWealth uma despesa de R$ 85,00 no mercado ontem.`

**URLs públicas:**
- Termos de uso: `https://cifrawealth.vercel.app/termos-de-uso`
- Política de privacidade: `https://cifrawealth.vercel.app/politica-de-privacidade`
- Site: `https://cifrawealth.vercel.app`

O Google exige ao menos três capacidades e três prompts de exemplo; pelo menos dois prompts devem começar com `@CifraWealth`.

## Ferramentas declaradas

As ferramentas são estáticas e limitadas:

1. `list_transaction_categories` — lista somente ID, nome e tipo das categorias do usuário. Não retorna saldo, extrato ou histórico.
2. `create_transaction` — cria uma receita ou despesa após solicitação e confirmação explícitas do usuário. Revalida categoria, titularidade, tipo, valor e data no backend. Usa idempotência por sessão e ID da requisição MCP. Declara `destructiveHint: true`.

Não são expostas ferramentas para consultar saldos, listar transações, alterar ou excluir movimentações.

## OAuth 2.1

- Dynamic Client Registration (RFC 7591), restrita aos hosts oficiais de callback do Google.
- Authorization Code com PKCE S256.
- Consentimento explícito na página web do CifraWealth, com login por e-mail/senha ou Google.
- Access token de 15 minutos; refresh token persistente com validade deslizante de 180 dias.
- Tokens de acesso, refresh e códigos de autorização são armazenados somente como hashes no banco.
- O refresh token é preservado na renovação para evitar que o usuário precise vincular a conta repetidamente.
- O endpoint de revogação invalida as sessões vinculadas.

## Banco de dados

A migration `20261129100000_gemini_connected_app_mcp` cria:

- `mcp_oauth_clients`
- `mcp_oauth_authorization_flows`
- `mcp_oauth_sessions`

O deploy do backend executa `prisma migrate deploy` antes do build conforme o comando de build do serviço Render.

## Google Connected Console

Após a publicação dos PRs e a aplicação da migration:

1. Solicite acesso ao preview da Connected Apps Platform.
2. Cadastre o nome, ícone, domínio, política de privacidade e termos do CifraWealth.
3. Baixe o arquivo de verificação de domínio no Console, copie somente o valor de `verification_tokens[0]` para `GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN` no Render e faça deploy. Confirme que `https://cifrawealth-backend.onrender.com/.well-known/google-connected-apps` retorna HTTP 200 sem redirecionamento.
4. Configure o MCP endpoint como `https://cifrawealth-backend.onrender.com/api/mcp`.
4. Configure OAuth usando os metadados públicos e o registro dinâmico de cliente.
5. Selecione o escopo `mcp`.
6. Marque `create_transaction` para exigir confirmação do usuário (HITL). A ferramenta também declara `destructiveHint: true`.
7. Configure os testadores e valide a integração no Gemini Apps Developer Mode antes de enviar para revisão/publicação.

A Connected Apps Platform está em prévia para desenvolvedores; criar o código do servidor não publica automaticamente o CifraWealth no Gemini.

## Testes

- Backend: `npm test`, `npm run typecheck`, `npm run typecheck:tests`, `npm run build`.
- Frontend: `npm run build`.
- MCP local: conecte o MCP Inspector ao endpoint local, configure OAuth e valide `initialize`, `tools/list`, consulta de categorias e criação com confirmação.
- Gemini Developer Mode: verifique o schema estático, credenciais OAuth, logs de eventos e prompt de confirmação da ferramenta de criação.
- Use um valor pequeno e uma categoria de teste para a primeira movimentação real.

## Limites

- A integração MCP permite que o usuário fale com o Gemini no aplicativo Gemini e utilize o CifraWealth como Connected App mesmo sem abrir a interface do CifraWealth.
- A disponibilidade de ativação por palavra-chave/assistente do sistema depende do produto Gemini, do aparelho e das configurações de voz. Não é uma garantia do protocolo MCP.
- Siri ainda exige uma integração iOS separada baseada em App Intents/App Shortcuts.
