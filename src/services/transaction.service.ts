import { categoryRepository } from "../repositories/category.repository.js";
import { transactionRepository } from "../repositories/transaction.repository.js";
import { env } from "../config/env.js";
import { createHookTraceNotifier } from "./hooktrace.service.js";
import type { TransactionFilters } from "../repositories/transaction.repository.js";
import { AppError } from "../utils/AppError.js";
import { parseDateOnly, toDateOnlyString, todayDateOnly } from "../utils/formatDate.js";
import { toDecimal, toMoneyNumber } from "../utils/money.js";
import type {
  CreateTransactionInput,
  ListTransactionsQuery,
  TransactionResponse,
  UpdateTransactionInput,
} from "../types/transaction.types.js";

function toTransactionResponse(transaction: {
  id_transacao: number;
  id_categoria: number;
  valor: unknown;
  tipo: string;
  descricao: string;
  data_transacao: Date;
  status: string | null;
}): TransactionResponse {
  return {
    id_transacao: transaction.id_transacao,
    id_categoria: transaction.id_categoria,
    valor: toMoneyNumber(transaction.valor as never),
    tipo: transaction.tipo as TransactionResponse["tipo"],
    descricao: transaction.descricao,
    data_transacao: toDateOnlyString(transaction.data_transacao),
    status: (transaction.status ?? "confirmada") as TransactionResponse["status"],
  };
}

async function ensureCategoryExists(
  id_categoria: number,
  userId: number,
  tipo: "receita" | "despesa"
): Promise<void> {
  const category = await categoryRepository.findByIdAndUser(id_categoria, userId);
  if (!category) throw new AppError("Categoria não encontrada.", 404);
  if (category.tipo !== tipo) {
    throw new AppError("O tipo da categoria deve corresponder ao tipo da transação.", 400);
  }
}

const hookTraceNotifier = createHookTraceNotifier(env.HOOKTRACE_CAPTURE_URL);

export const transactionService = {
  async list(userId: number, query: ListTransactionsQuery): Promise<TransactionResponse[]> {
    const filters: TransactionFilters = {
      ...(query.tipo !== undefined && { tipo: query.tipo }),
      ...(query.id_categoria !== undefined && { id_categoria: query.id_categoria }),
      ...(query.data_inicio !== undefined && { data_inicio: parseDateOnly(query.data_inicio) }),
      ...(query.data_fim !== undefined && { data_fim: parseDateOnly(query.data_fim) }),
      ...(query.status !== undefined && { status: query.status }),
      ...(query.limit !== undefined && { limit: query.limit }),
      ...(query.page !== undefined && { page: query.page }),
    };
    const transactions = await transactionRepository.findAllByUser(userId, filters);
    return transactions.map(toTransactionResponse);
  },

  async getById(id: number, userId: number): Promise<TransactionResponse> {
    const transaction = await transactionRepository.findByIdAndUser(id, userId);
    if (!transaction) throw new AppError("Transação não encontrada.", 404);
    return toTransactionResponse(transaction);
  },

  async create(
    userId: number,
    input: CreateTransactionInput,
    quickRequestId?: string
  ): Promise<TransactionResponse> {
    await ensureCategoryExists(input.id_categoria, userId, input.tipo);

    const matchesRequest = (transaction: Awaited<ReturnType<typeof transactionRepository.findByQuickRequestId>>): boolean => {
      if (!transaction) return false;
      return (
        transaction.id_categoria === input.id_categoria &&
        Number(transaction.valor) === Number(input.valor) &&
        transaction.tipo === input.tipo &&
        transaction.descricao === input.descricao &&
        toDateOnlyString(transaction.data_transacao) === input.data_transacao &&
        (transaction.status ?? "confirmada") === (input.status ?? (input.data_transacao > todayDateOnly() ? "pendente" : "confirmada"))
      );
    };

    if (quickRequestId) {
      const existing = await transactionRepository.findByQuickRequestId(userId, quickRequestId);
      if (existing) {
        if (!matchesRequest(existing)) {
          throw new AppError("Este identificador de lançamento já foi utilizado com outros dados.", 409);
        }
        return toTransactionResponse(existing);
      }
    }

    try {
      const transaction = await transactionRepository.create(userId, {
        id_categoria: input.id_categoria,
        valor: toDecimal(input.valor),
        tipo: input.tipo,
        descricao: input.descricao,
        data_transacao: parseDateOnly(input.data_transacao),
        status: input.status ?? (input.data_transacao > todayDateOnly() ? 'pendente' : 'confirmada'),
        ...(quickRequestId !== undefined && { quick_request_id: quickRequestId }),
      });
      const response = toTransactionResponse(transaction);
      // HookTrace is optional and best-effort; it must never block or roll back the transaction.
      void hookTraceNotifier.transactionCreated(response);
      return response;
    } catch (error) {
      // A concurrent retry may reach the database before the first request finishes.
      // The unique index guarantees only one transaction is created.
      if (quickRequestId && typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
        const existing = await transactionRepository.findByQuickRequestId(userId, quickRequestId);
        if (existing) {
          if (!matchesRequest(existing)) {
            throw new AppError("Este identificador de lançamento já foi utilizado com outros dados.", 409);
          }
          return toTransactionResponse(existing);
        }
      }
      throw error;
    }
  },

  async update(
    id: number,
    userId: number,
    input: UpdateTransactionInput
  ): Promise<TransactionResponse> {
    const current = await transactionService.getById(id, userId);
    await ensureCategoryExists(input.id_categoria ?? current.id_categoria, userId, input.tipo ?? current.tipo);

    const transaction = await transactionRepository.update(id, userId, {
      ...(input.id_categoria !== undefined && { id_categoria: input.id_categoria }),
      ...(input.valor !== undefined && { valor: toDecimal(input.valor) }),
      ...(input.tipo !== undefined && { tipo: input.tipo }),
      ...(input.descricao !== undefined && { descricao: input.descricao }),
      ...(input.data_transacao !== undefined && { data_transacao: parseDateOnly(input.data_transacao) }),
      ...(input.status !== undefined && { status: input.status }),
    });
    return toTransactionResponse(transaction);
  },

  async remove(id: number, userId: number): Promise<void> {
    await transactionService.getById(id, userId);
    await transactionRepository.delete(id, userId);
  },
};
