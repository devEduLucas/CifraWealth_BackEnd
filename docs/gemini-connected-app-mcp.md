# Publicação do CifraWealth como Connected App MCP do Gemini

Este documento prepara a configuração do **CifraWealth como MCP Server** no Google Connected Console. A conexão principal deve ser MCP Server para funcionar nos produtos Google compatíveis em Android, iOS e Web. O AppFunction Android existente é complementar e não substitui esta conexão.

## Estado do servidor

- Endpoint MCP: `https://cifrawealth-backend.onrender.com/api/mcp`
- OAuth Authorization Server Metadata: `https://cifrawealth-backend.onrender.com/.well-known/oauth-authorization-server`
- OAuth Protected Resource Metadata: `https://cifrawealth-backend.onrender.com/.well-known/oauth-protected-resource/api/mcp`
- Domain verification: `https://cifrawealth-backend.onrender.com/.well-known/google-connected-apps`
- Dynamic Client Registration: anunciado pelo campo `registration_endpoint` no Authorization Server Metadata.
- OAuth: user-delegated Authorization Code, PKCE S256, access token e refresh token.

O serviço do Render executa `npm run prisma:migrate` durante o build. A migração `20261129100000_gemini_connected_app_mcp` cria as tabelas de clientes OAuth, fluxos de autorização e sessões MCP. Não prossiga com a homologação se a implantação ou a migração falhar.

## Detalhes públicos sugeridos

Use o mesmo nome em toda a configuração. Confirme a categoria no seletor do Console antes de salvar: o Google informa que a categoria define requisitos mínimos e não pode ser alterada após a criação do Connected App. Escolha a opção que descreva com precisão um gerenciador de finanças pessoais, sem declarar serviços bancários ou de investimento que o CifraWealth não oferece.

- **Nome:** CifraWealth
- **Nome de invocação:** `@CifraWealth`
- **Tipo de conexão:** MCP server
- **Descrição (menos de 30 palavras):**

  Organize suas finanças: consulte categorias, registre receitas e despesas, acompanhe transações e veja resumos financeiros com autorização.

### Capacidades

Cadastre uma capacidade por entrada, sem numeração:

- Consultar categorias pessoais e escolher a classificação correta de receitas e despesas.
- Criar categorias de receitas e despesas na conta conectada.
- Registrar receitas e despesas após confirmação explícita do usuário.
- Consultar transações por período, categoria, tipo e situação.
- Consultar resumo de receitas, despesas, saldo e totais por categoria.

### Prompts de exemplo

Cadastre pelo menos três prompts. Dois começam com `@CifraWealth` e outro menciona o nome naturalmente:

- @CifraWealth registre uma despesa de R$ 85,00 na categoria Alimentação hoje
- @CifraWealth crie a categoria Academia para despesas
- Mostre no CifraWealth quanto gastei com alimentação neste mês

Os exemplos descrevem as ferramentas expostas nesta versão; não anuncie edição, exclusão, transferências ou integração bancária.

### URLs públicas

- **Política de privacidade:** `https://cifrawealth.vercel.app/politica-de-privacidade`
- **Termos de uso:** `https://cifrawealth.vercel.app/termos-de-uso`
- **Website:** `https://cifrawealth.vercel.app/`

Antes de salvar no Console, confirme que as duas páginas legais retornam HTTP 200 sem autenticação e que a versão publicada na Vercel contém a divulgação atualizada da integração MCP.

## Configuração no Render

O domínio de verificação pertence ao host do backend, `cifrawealth-backend.onrender.com`, não ao domínio da Vercel.

1. No Google Connected Console, crie o Connected App e abra a verificação de domínio.
2. Baixe o arquivo `google-connected-apps.json` e copie o token exatamente como fornecido pelo Google.
3. No serviço Render `CifraWealth_BackEnd`, adicione ou atualize a variável secreta `GOOGLE_CONNECTED_APP_VERIFICATION_TOKEN` com esse valor. Não inclua o token no Git, no README ou em logs.
4. Mantenha `MCP_SERVER_URL=https://cifrawealth-backend.onrender.com` (sem `/api` no final). Se a variável não existir, o backend usa esse domínio como padrão.
5. Aguarde a atualização do serviço e verifique que `https://cifrawealth-backend.onrender.com/.well-known/google-connected-apps` responde diretamente com HTTP 200 e JSON no formato abaixo, sem redirecionamento:

   ```json
   {
     "verification_tokens": [
       "TOKEN_FORNECIDO_PELO_GOOGLE"
     ]
   }
   ```

6. Volte ao Console e selecione Verify domain. Não avance enquanto a propriedade do domínio não estiver verificada.

Sem o token real, a rota responde 404 intencionalmente. Nunca coloque um token inventado.

## OAuth e sincronização

No Connected Console, escolha:

1. MCP server como tipo de conexão.
2. O endpoint HTTPS `https://cifrawealth-backend.onrender.com/api/mcp`.
3. Servidor com autorização obrigatória.
4. Modelo **User-delegated (Authorization Code)**, pois cada pessoa deve autorizar sua própria conta CifraWealth.
5. Registro do cliente **Dynamic client registration**. O Authorization Server Metadata anuncia o endpoint de registro, e o servidor aceita PKCE S256.
6. Autenticação do desenvolvedor via popup (recomendada pelo Google); use redirect somente se a janela de autenticação não funcionar.

O Google apresenta URIs de redirecionamento específicos do Connected App. Copie os valores exatos do Console e confira se estão cobertos pela validação de redirect URI do backend, que aceita os hosts oficiais `oauth-redirect.googleusercontent.com`, `oauth-redirect-sandbox.googleusercontent.com` e `oauth-redirect-test.googleusercontent.com`, com caminhos `/r/{id}` ou `/a/{id}`. Se o Console apresentar outro host ou formato, ajuste e teste a allowlist antes de registrar o cliente; não amplie a allowlist para domínios genéricos.

Depois que a autenticação de desenvolvedor estiver concluída, selecione Sync tools. A versão atual deve apresentar exatamente estas cinco ferramentas:

1. `list_transaction_categories`
2. `create_category`
3. `create_transaction`
4. `list_transactions`
5. `get_financial_summary`

As ferramentas são declaradas estaticamente no servidor. Não acrescente dispatcher genérico nem ferramenta que exponha comandos arbitrários.

## Segurança, permissões e confirmação

- Habilite as cinco ferramentas que fazem parte desta versão.
- Não solicite sinais de localização precisa ou aproximada: nenhuma ferramenta precisa de localização.
- `list_transaction_categories`, `list_transactions` e `get_financial_summary` são somente leitura.
- `create_category` e `create_transaction` têm `destructiveHint: true`. Verifique no painel de cada ferramenta que **User confirmation required** está ativo.
- A autorização OAuth permite o uso das ferramentas da conta, mas não substitui a confirmação de cada criação de categoria ou movimentação.
- Os resumos incluem apenas transações confirmadas até hoje em São Paulo. A consulta de transações pode incluir pendentes, de acordo com o filtro solicitado.
- O servidor não oferece transferências, conexões com contas bancárias externas, edição ou exclusão de transações/categorias.

## Região e idioma

Em Availability, escolha Brasil e Português (Brasil) caso essas opções estejam disponíveis no Console para este Connected App, além dos produtos Google pretendidos. O Console controla a disponibilidade geográfica, os idiomas e os produtos por versão. Não anuncie disponibilidade no Brasil antes de a opção estar selecionada e o teste regional ser aprovado.

## Contas de teste e homologação

Para autorização User-delegated, o Google exige dados de teste previamente preparados, realistas e com 2FA desativada para que sua equipe possa executar a revisão. Crie uma conta de homologação separada, com categorias e transações fictícias coerentes. Não use dados financeiros reais, não reutilize a conta pessoal do desenvolvedor e não grave usuário/senha em repositório Git.

- Forneça as credenciais de homologação somente no canal seguro solicitado pelo Google.
- Adicione as contas de teste `@gmail.com` à lista de testadores no Connected Console. Inclua também a conta que será usada para testar.
- Se houver faixa de prévia, use a mesma conta autorizada como testadora e confirme que a versão do Connected App está disponível.
- Teste no Gemini: autorização inicial, reconexão, revogação, os cinco prompts, filtros de datas/categorias, confirmação de criações, reenvio de chamadas, conta sem categorias e erros de validação.
- Verifique especialmente que o resumo não contabiliza movimentações pendentes e que um usuário nunca enxerga categorias ou transações de outro usuário.
- O Google recomenda validar com Gemini Apps Developer Mode antes de enviar a versão para revisão.

## Revisão e publicação

1. Complete os detalhes públicos, a verificação de domínio, OAuth, sincronização e disponibilidade.
2. Salve as configurações do MCP e os estados de confirmação obrigatória.
3. Adicione os testadores e execute a matriz de homologação.
4. Resolva todos os erros bloqueantes apresentados pelo Console.
5. Envie a versão para revisão pelo Connected Console.
6. Publique somente depois de o Google aprovar a versão e de você decidir disponibilizá-la ao público.

Depois da publicação, a versão enviada fica bloqueada para alterações de ferramentas e descrições. Mudanças futuras exigem uma nova versão e nova sincronização/revisão. Não altere a lista de ferramentas de produção sem preparar a próxima versão do Connected App.

## Estado externo que ainda depende do Console

A implementação no Git não cria nem publica o Connected App no Google. As ações abaixo precisam ser feitas na conta administrativa do Google:

- Aceitar os termos da Connected Apps Platform, se solicitados (somente administrador).
- Criar o Connected App MCP Server e selecionar a categoria correta.
- Gerar, fornecer ao Render e verificar o token de domínio.
- Registrar OAuth e copiar/validar os redirect URIs gerados pelo Google.
- Autenticar o desenvolvedor e sincronizar a lista de ferramentas.
- Configurar confirmação, país, idioma e produtos.
- Adicionar contas de teste, fornecer credenciais de homologação pelo canal seguro, testar, enviar para revisão e publicar após aprovação.
