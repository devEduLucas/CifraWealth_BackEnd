# Lançamento por voz pelo widget Android

## Objetivo

Permitir iniciar um lançamento por voz diretamente no widget do CifraWealth, sem abrir a tela principal do aplicativo e sem depender do Gemini Connected Apps.

## Fluxo

1. O usuário toca em **Falar com Cifra** no widget.
2. O Android abre uma Activity nativa dedicada à captura de voz. A permissão de microfone é solicitada quando necessário.
3. O `SpeechRecognizer` do Android reconhece uma única frase em `pt-BR`. O reconhecimento no dispositivo é preferido quando disponível; o provedor padrão pode usar rede, conforme a implementação instalada.
4. O CifraWealth interpreta tipo, valor e descrição localmente.
5. O app consulta somente as categorias da conta por `GET /api/widgets/voice-categories`.
6. O app sugere uma categoria usando palavras-chave locais; o usuário pode escolher outra ou criar uma categoria ali mesmo. Depois, confirma explicitamente o resumo.
7. O cliente envia a transação para `POST /api/widgets/voice-transactions`, usando a sessão restrita do widget e `Idempotency-Key`.

O áudio e a frase reconhecida não são enviados ao backend. O backend recebe apenas os campos da transação após a confirmação do usuário.

## Contratos

### Consultar categorias

`GET /api/widgets/voice-categories?tipo=despesa|receita`

Autenticação: `Authorization: Bearer <widget-token>`

Retorna somente `id_categoria`, `nome` e `tipo` das categorias pertencentes à conta autenticada. A categoria exclusiva de importação bancária é omitida.

### Criar categoria a partir da interface de voz

`POST /api/widgets/voice-categories`

Autenticação: `Authorization: Bearer <widget-token>`

Corpo:
```json
{
  "nome": "Pets",
  "tipo": "despesa"
}
```

A API limita o nome a 50 caracteres, exige o tipo da movimentação, rejeita campos extras, valida duplicidade por usuário/tipo e impede criar a categoria reservada para importação de extratos. A nova categoria pertence somente à conta autenticada e é retornada para ser selecionada na movimentação.

### Criar transação

`POST /api/widgets/voice-transactions`

Autenticação: `Authorization: Bearer <widget-token>`

Cabeçalho obrigatório: `Idempotency-Key: <uuid>`

Corpo:
```json
{
  "id_categoria": 4,
  "valor": 45.9,
  "tipo": "despesa",
  "descricao": "Supermercado",
  "data_transacao": "AAAA-MM-DD"
}
```

A API valida novamente a titularidade e o tipo da categoria, o valor, a descrição e a data. A chave de idempotência impede duplicatas em novas tentativas.

## Segurança

- O token é o mesmo token restrito do dispositivo/widget, armazenado cifrado pelo Android Keystore.
- A credencial não concede acesso ao histórico, saldos, extratos, edição, exclusão, perfil ou dados de outras contas.
- O endpoint de criação só é chamado após o usuário confirmar o resumo na interface nativa.
- O usuário pode revogar a sessão ao sair da conta ou remover o acesso do widget.
- Os endpoints de voz têm limitação de requisições por IP.
- A API nunca recebe o áudio ou a transcrição bruta, apenas os campos validados do lançamento.

## Persistência da sessão do dispositivo

A credencial restrita do widget não expira por tempo sem uso. Depois de provisionada uma vez, ela continua disponível mesmo que o aplicativo principal fique fechado por dias ou meses. O servidor armazena somente o hash do token e mantém os escopos limitados às operações documentadas nesta página.

A sessão é revogada quando o usuário sai da conta no dispositivo, quando as credenciais da conta são alteradas (redefinição de senha ou vínculo inicial com Google) ou quando a conta é excluída. O segredo em texto puro permanece cifrado pelo Android Keystore no aparelho. A migração converte as sessões antigas ainda válidas para esse comportamento; sessões antigas que já estavam expiradas precisam ser provisionadas novamente ao abrir o app uma vez.

## Limites desta primeira versão

- É necessário tocar no botão do widget; não há escuta contínua nem palavra de ativação "Cifra".
- A confirmação final é feita por toque no botão da tela nativa. A confirmação falada poderá ser acrescentada depois.
- A disponibilidade de reconhecimento offline em português depende do serviço e dos modelos instalados no aparelho. A preferência por reconhecimento no dispositivo não é garantida por todos os provedores.
- Esta é uma implementação Android; iOS exigirá fluxo nativo separado.