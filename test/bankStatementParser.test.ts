import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBankStatement, parsePdfStatementText } from "../src/services/bankStatementParser.service.js";

function itemAt<T>(items: T[], index: number): T {
  const item = items[index];
  assert.ok(item, `Expected an item at index ${index}`);
  return item;
}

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
  const first = itemAt(result, 0);
  const second = itemAt(result, 1);
  assert.equal(first.date, "2026-11-25");
  assert.equal(first.amount, 125.9);
  assert.equal(first.suggestedType, "despesa");
  assert.equal(first.description, "Compra mercado");
  assert.equal(second.suggestedType, "receita");
});

test("parses Brazilian CSV with semicolon and decimal comma", () => {
  const csv = "Data;Descrição;Valor\n25/11/2026;Mercado;-125,90\n26/11/2026;Salário;2.500,00";
  const result = parseBankStatement("extrato.csv", csv);
  assert.equal(result.length, 2);
  const first = itemAt(result, 0);
  const second = itemAt(result, 1);
  assert.equal(first.amount, 125.9);
  assert.equal(first.suggestedType, "despesa");
  assert.equal(second.amount, 2500);
  assert.equal(second.suggestedType, "receita");
});

test("creates stable fingerprints for repeated statement entries", () => {
  const csv = "date,description,amount\n2026-11-25,Store,-10.00";
  const first = itemAt(parseBankStatement("file.csv", csv), 0);
  const second = itemAt(parseBankStatement("file.csv", csv), 0);
  assert.equal(first.fingerprint, second.fingerprint);
});

test("parses PDF statement rows using Brazilian debit and credit markers", () => {
  const pdfText = `Extrato de conta corrente
Data Histórico Lançamento (R$) Saldo (R$)
05/11/2026 PIX ENVIADO JOAO 50,00 D 1.450,00
06/11/2026 PIX RECEBIDO MARIA 200,00 C 1.650,00
07/11/2026 COMPRA SUPERMERCADO -180,00 1.470,00
08/11/2026 Saldo do dia 1.470,00`;

  const result = parsePdfStatementText(pdfText);
  assert.equal(result.length, 3);
  const first = itemAt(result, 0);
  const second = itemAt(result, 1);
  const third = itemAt(result, 2);
  assert.equal(first.date, "2026-11-05");
  assert.equal(first.amount, 50);
  assert.equal(first.suggestedType, "despesa");
  assert.equal(second.amount, 200);
  assert.equal(second.suggestedType, "receita");
  assert.equal(third.amount, 180);
  assert.equal(third.suggestedType, "despesa");
});

test("parses Itaú PF statement layout, multiline descriptions and ignores daily balances", () => {
  const pdfText = `Extrato conta corrente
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
20/11/2026 0,00`;

  const result = parsePdfStatementText(pdfText);
  assert.equal(result.length, 5);
  const first = itemAt(result, 0);
  const third = itemAt(result, 2);
  const fourth = itemAt(result, 3);
  const fifth = itemAt(result, 4);
  assert.equal(first.date, "2026-11-27");
  assert.equal(first.amount, 6.8);
  assert.equal(first.suggestedType, "despesa");
  assert.match(first.description, /SILVINO SANTANA/);
  assert.equal(third.amount, 7.5);
  assert.equal(third.suggestedType, "receita");
  assert.match(third.description, /PAULA/);
  assert.equal(fourth.amount, 15);
  assert.equal(fourth.suggestedType, "despesa");
  assert.match(fourth.description, /CODE/);
  assert.equal(fifth.amount, 80);
  assert.equal(fifth.suggestedType, "receita");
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
