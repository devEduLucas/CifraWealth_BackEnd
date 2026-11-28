# Widget: favoritos e lançamento em segundo plano

## Objetivo

Permitir que o usuário registre uma movimentação tocando em um favorito no widget Android, sem abrir a interface do aplicativo.

## Segurança e autenticação

- O aplicativo cria uma sessão de widget separada do JWT normal do usuário.
- A credencial do widget tem validade de 30 dias, é exclusiva por usuário/dispositivo e pode ser revogada.
- O banco armazena somente SHA-256 da credencial; o token em texto puro é devolvido uma única vez ao app.
- O Mobile armazena a credencial e a URL HTTPS da API cifradas com AES-GCM e uma chave Android Keystore.
- A credencial nativa do dispositivo tem escopo reduzido: `POST /widgets/quick-transactions`, `GET /widgets/assistant/categories` e `POST /widgets/assistant/transactions`. Ela não pode consultar histórico, editar ou excluir movimentações, nem alterar dados da conta.
- A operação só aceita um favorito já cadastrado pelo próprio usuário. O backend verifica usuário, favorito e fingerprint, e obtém valor, categoria, descrição e tipo do cadastro. O token não permite enviar livremente valores ou categorias.
- Se o favorito for alterado enquanto uma tarefa estiver offline, o fingerprint antigo não corresponde; a API responde 409 e não grava dados diferentes do que foi tocado.
- O endpoint tem rate limit de 60 requisições por minuto por IP.
- Logout revoga a sessão remota e sempre apaga o segredo local; se o aparelho estiver offline, o segredo local é apagado e a sessão remota expira em até 30 dias.

## Favoritos

- Até quatro favoritos por usuário.
- Cada favorito tem título no widget, descrição da transação, valor fixo, receita/despesa e categoria.
- O backend valida que a categoria pertence ao usuário e tem o mesmo tipo da movimentação.
- Posições são administradas pelo backend e não são fornecidas pelo cliente.

## Endpoints

Com JWT normal:
- `POST /widgets/sessions` — body `{ "deviceId": "<uuid>" }`; retorna token do widget e vencimento.
- `DELETE /widgets/sessions/:deviceId` — revoga a sessão do dispositivo.
- `GET /widgets/favorites`
- `POST /widgets/favorites`
- `PUT /widgets/favorites/:id`
- `DELETE /widgets/favorites/:id`

Com token restrito do dispositivo:
- `POST /widgets/quick-transactions`
- `GET /widgets/assistant/categories?tipo=despesa|receita` — retorna somente ID, nome e tipo das categorias do próprio usuário, omitindo a categoria exclusiva de importação bancária.
- `POST /widgets/assistant/transactions` — body `{ "id_categoria": 1, "valor": 32, "tipo": "despesa", "descricao": "Almoço", "data_transacao": "AAAA-MM-DD" }`; exige `Idempotency-Key` UUID. A categoria é revalidada no servidor e o serviço padrão de transações garante idempotência.
- Cabeçalho obrigatório `Authorization: Bearer <widget-token>`
- Cabeçalho obrigatório `Idempotency-Key: <uuid>`
- Corpo `{ "id_widget_favorite": 1, "fingerprint": "<sha256>", "data_transacao": "AAAA-MM-DD" }`

O lançamento é criado como confirmado, reutilizando o serviço e a chave de idempotência de transações existentes.

## Android

- O widget lê favoritos locais cifrados, sem exibir saldos ou valores financeiros.
- Um toque inicia um `WorkManager` com restrição de rede conectada.
- A tarefa preserva snapshot do favorito, data do toque e chave de idempotência.
- Em falhas de rede ou respostas 429/5xx, WorkManager tenta novamente com backoff.
- Em 401/403, a credencial local é removida e o usuário precisa abrir o app para reconectar.
- O servidor revalida o fingerprint antes de gravar; favoritos modificados enquanto offline não geram lançamentos com conteúdo inesperado.

## Configuração e teste

1. Garanta que o build Android tenha `EXPO_PUBLIC_API_URL` definida como URL HTTPS pública da API, incluindo `/api`.
2. Rode `npm ci`, `npm test` e `npm run build` no backend.
3. Execute `npx prisma migrate deploy` via fluxo de deploy do backend.
4. No Mobile, rode `npm ci`, `npx expo prebuild --platform android`, `npx expo-doctor` e gere um novo APK com EAS.
5. Instale o APK, faça login, abra **Transações > Favoritos do widget** e configure um favorito de valor pequeno.
6. Adicione/atualize o widget na tela inicial e toque no favorito. Confirme que o app não abre e que a transação aparece uma única vez como confirmada.
7. Teste sem internet: toque em um favorito, reative a conexão e aguarde WorkManager concluir. Confirme o status no widget e a transação no app.
8. Altere o favorito enquanto há uma tarefa pendente: a requisição antiga deve receber 409, não lançar valor novo inesperadamente.

## Limites conhecidos

- AppFunctions para Gemini exige Android 16 (API 36) ou superior. A disponibilidade do Gemini depende da Connected Apps Platform, atualmente em prévia para desenvolvedores, e da aprovação/ligação do app no Google Play.
- A função do assistente não grava transações automaticamente com dados incompletos: o agente deve perguntar o que faltar ou pedir confirmação quando houver ambiguidade.
- Esta entrega é Android. iOS precisará de App Intents/App Shortcuts em uma etapa separada.
- Android Doze, fabricante e bateria podem atrasar tarefas WorkManager; isso não afeta a chamada síncrona da AppFunction quando o sistema a invoca.
