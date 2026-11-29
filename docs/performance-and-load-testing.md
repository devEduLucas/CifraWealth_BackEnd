# Desempenho e teste de carga

## Fluxo de autenticação

O login executa:
1. Consulta do usuário por e-mail.
2. Comparação assíncrona do hash bcrypt.
3. Verificação de e-mail confirmado.
4. Assinatura do JWT.
5. Atualização informativa de `ultimo_login` em segundo plano.

As consultas do login e do middleware JWT usam `select` explícito e não carregam `foto_perfil`/`capa_perfil` (campos MEDIUMTEXT) sem necessidade.

## Observabilidade

O backend registra:
- `[HTTP_PERF]`: método, rota, status e duração total de requisições lentas ou com erro.
- `[AUTH_PERF]`: duração de busca do usuário, bcrypt e total do login quando o tempo ultrapassa `SLOW_REQUEST_MS`.
- `[DB_PERF]`: duração e target de consultas Prisma acima de `SLOW_QUERY_MS`.

Não são registrados corpo da requisição, token, e-mail, SQL bruto ou parâmetros. Valores padrão:
- `SLOW_REQUEST_MS=500`
- `SLOW_QUERY_MS=250`

Use essas métricas para distinguir demora de proxy/cold start, busca no banco, bcrypt e consultas de negócio.

## Teste com k6

**Não aponte os scripts para produção.** Crie uma homologação com banco isolado, um usuário exclusivo de teste e volume de transações/categorias/metas próximo do esperado em produção. Use segredos apenas em variáveis de ambiente; nunca os grave nos scripts ou no Git.

Instale o k6 na máquina de teste. Execute a partir da raiz do repositório:

### Rajada de login simultâneo

O script executa exatamente um login por usuário virtual. O padrão é 10 usuários, ajustável até 25 para respeitar o limitador padrão de 30 tentativas/IP em 15 minutos.

```bash
k6 run -e BASE_URL=https://SUA-API-DE-HOMOLOGACAO -e TEST_EMAIL=usuario-de-teste -e TEST_PASSWORD='senha-de-teste' -e VUS=10 load-tests/login-burst.js
```

### Tráfego autenticado sustentado

O setup faz um login e os usuários virtuais simulam consultas de dashboard, histórico e categorias. Não cria, altera nem exclui dados.

```bash
k6 run -e BASE_URL=https://SUA-API-DE-HOMOLOGACAO -e TEST_EMAIL=usuario-de-teste -e TEST_PASSWORD='senha-de-teste' load-tests/steady-read.js
```

A rampa chega a 80 usuários virtuais e retorna a zero. Ajuste os estágios gradualmente conforme os recursos observados.

### Como interpretar

Para cada etapa, registre:
- p50, p95 e p99 por endpoint;
- requisições por segundo e taxa de HTTP 4xx/5xx;
- CPU e memória do serviço;
- tempo e contagem de consultas lentas;
- conexões e CPU/memória do banco;
- instâncias disponíveis e região do app e do banco.

Interrompa o teste se erros ultrapassarem 1%, p95 superar 2 segundos por mais de um minuto, CPU ficar acima de 90%, memória superar 90% ou conexões do banco ultrapassarem 80% do limite. Esses são limites operacionais conservadores para o teste, não uma estimativa da capacidade final do produto.

Os scripts não simulam escrita, e o teste de leitura usa um único usuário/dataset. Para validar criação concorrente de transações, crie um cenário de homologação separado, com vários usuários de teste e dados descartáveis. Não use a conta financeira real.

## Conexões do MySQL

O pool deve ser dimensionado depois de confirmar o limite de conexões do provedor e somar o máximo de conexões de todas as instâncias. Não copie um `connection_limit` arbitrário para produção: uma configuração excessiva pode esgotar o banco; uma muito baixa cria fila no pool. O uso de uma URL interna/privada ou de um pooler depende do provedor, região e plano atuais.

## Primeira requisição e cold start

Compare a primeira requisição após inatividade com as seguintes. Se somente a primeira for lenta, verifique suspensão/cold start do serviço ou banco antes de otimizar consultas. Um serviço Render Free pode suspender por inatividade; serviços pagos não têm esse comportamento. Confirme o plano real no Dashboard.
