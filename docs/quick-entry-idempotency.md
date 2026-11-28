# Lançamento rápido e idempotência

O fluxo de Lançamento Rápido reutiliza o endpoint autenticado `POST /transactions`.

## Contrato

Envie a transação normalmente e inclua um UUID no cabeçalho:

```http
Idempotency-Key: 3e0d8cc4-2d5f-4e49-b3ba-7a9d5f9b7c21
```

O backend persiste a chave em `transacoes.quick_request_id`, com índice único por usuário. Assim:

- A mesma chave e o mesmo conteúdo retornam a transação já criada.
- Requisições concorrentes com a mesma chave não criam duas transações.
- A mesma chave com conteúdo diferente retorna HTTP 409.
- Sem o cabeçalho, o comportamento atual do endpoint permanece inalterado.

O cliente deve gerar a chave uma vez por ação, reutilizá-la em novas tentativas de rede e gerar outra quando o usuário alterar os dados do lançamento.

## Reutilização

Esse contrato é a base para:
- formulário de lançamento rápido;
- widget com favoritos;
- ações de voz e Siri;
- fila local para envios que falharem por falta de conexão.

Os clientes externos ao aplicativo devem enviar também o token Bearer do usuário autenticado. A chave de idempotência não substitui a autenticação.

## Migration

A migration `20261128180000_quick_transaction_idempotency` adiciona a coluna nullable e o índice composto por usuário. Transações antigas mantêm `NULL` e continuam funcionando sem alteração.
