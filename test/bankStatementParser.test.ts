import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBankStatement, parsePdfStatementText } from "../src/services/bankStatementParser.service.js";

test("parses OFX statement transactions and direction", () => {
  const ofx = `<OFX>
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261125120000
<TRNAMT>-125.90
<NAME>SUPERMERCADO
<MEMO>Compra mercado
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261126120000
<TRNAMT>2500.00
<NAME>SALARIO
</STMTTRN>
</BANKTRANLIST>
</OFX>`;

  const result = parseBankStatement("conta.ofx", ofx);
  assert.equal(result.length, 2);
  assert.equal(result[0].date, "2026-11-25");
  assert.equal(result[0].amount, 125.9);
  assert.equal(result[0].suggestedType, "despesa");
  assert.equal(result[0].description, "Compra mercado");
  assert.equal(result[1].suggestedType, "receita");
});

test("parses Brazilian CSV with semicolon and decimal comma", () => {
  const csv = "Data;Descrição;Valor\n25/11/2026;Mercado;-125,90\n26/11/2026;Salário;2.500,00";
  const result = parseBankStatement("extrato.csv", csv);
  assert.equal(result.length, 2);
  assert.equal(result[0].amount, 125.9);
  assert.equal(result[0].suggestedType, "despesa");
  assert.equal(result[1].amount, 2500);
  assert.equal(result[1].suggestedType, "receita");
});

test("creates stable fingerprints for repeated statement entries", () => {
  const csv = "date,description,amount\n2026-11-25,Store,-10.00";
  const first = parseBankStatement("file.csv", csv)[0];
  const second = parseBankStatement("file.csv", csv)[0];
  assert.equal(first.fingerprint, second.fingerprint);
});

test("parses PDF statement rows using Brazilian debit and credit markers", () => {
  const pdfText = \`Extrato de conta corrente
Data Histórico Lançamento (R$) Saldo (R$)
05/11/2026 PIX ENVIADO JOAO 50,00 D 1.450,00
06/11/2026 PIX RECEBIDO MARIA 200,00 C 1.650,00
07/11/2026 COMPRA SUPERMERCADO -180,00 1.470,00
08/11/2026 Saldo do dia 1.470,00\`;

  const result = parsePdfStatementText(pdfText);
  assert.equal(result.length, 3);
  assert.equal(result[0].date, "2026-11-05");
  assert.equal(result[0].amount, 50);
  assert.equal(result[0].suggestedType, "despesa");
  assert.equal(result[1].amount, 200);
  assert.equal(result[1].suggestedType, "receita");
  assert.equal(result[2].amount, 180);
  assert.equal(result[2].suggestedType, "despesa");
});

test("parses Itaú PF statement layout, multiline descriptions and ignores daily balances", () => {
  const pdfText = \`Extrato conta corrente
Período de visualização: 29/09/2026 até 28/11/2026
Lançamentos
Data Lançamentos Descrição Valor (R$) Saldo (R$)
27/11/2026 PIX ENVIADO RENATO GUILHERME -6,80
SILVINO SANTANA
27/11/2026 PIX ENVIADO MARIA LUCIENE FERREIRA -2,00
DA SILVA SANTOS
23/11/2026 0,00
22/11/2026 PIX RECEBIDO VICTOR HUGO GOIS DE 7,50
PAULA
22/11/2026 PAGAMENTO DE PIX QR -15,00
CODE ERICA CRISTINA SILVA
21/11/2026 PIX RECEBIDO CENTRAL DOS CALCADOS 80,00
LTDA
Data Lançamentos Descrição Valor (R$) Saldo (R$)
20/11/2026 0,00\`;

  const result = parsePdfStatementText(pdfText);
  assert.equal(result.length, 5);
  assert.equal(result[0].date, "2026-11-27");
  assert.equal(result[0].amount, 6.8);
  assert.equal(result[0].suggestedType, "despesa");
  assert.match(result[0].description, /SILVINO SANTANA/);
  assert.equal(result[2].amount, 7.5);
  assert.equal(result[2].suggestedType, "receita");
  assert.match(result[2].description, /PAULA/);
  assert.equal(result[3].amount, 15);
  assert.equal(result[3].suggestedType, "despesa");
  assert.match(result[3].description, /CODE/);
  assert.equal(result[4].amount, 80);
  assert.equal(result[4].suggestedType, "receita");
});

test("does not guess the type of a PDF movement without a sign or credit/debit marker", () => {
  assert.throws(
    () => parsePdfStatementText("05/11/2026 MOVIMENTACAO 50,00"),
    /não foi possível identificar movimentações/i
  );
});

test("rejects scanned PDFs whose extracted text has no transaction rows", () => {
  assert.throws(
    () => parsePdfStatementText("Extrato bancário\nImagem digitalizada\nNenhum texto disponível"),
    /escaneado como imagem/i
  );
});
