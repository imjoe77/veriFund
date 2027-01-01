import "server-only";

import { db } from "@/lib/db";
import { recordAudit } from "@/lib/audit";
import { getEventAccess } from "@/lib/auth/access";
import type { Principal } from "@/lib/auth/session";
import { computeCategorySpend, computeFinancialSnapshot, PENDING_PROBABILITY, type ExpenseLike } from "@/lib/finance/calc";
import {
  forecastBudget,
  historicalCategoryRatios,
  summarizeHistoricalComparison,
  type ForecastInput,
  type ForecastResult,
  type HistoricalEvent,
} from "@/lib/intelligence/forecast";

const HISTORY_LIMIT = 6;

export type ForecastPayload = {
  forecast: ForecastResult;
  comparison: ReturnType<typeof summarizeHistoricalComparison>;
  historicalEvents: Array<{
    id: string;
    name: string;
    startDate: Date;
    endDate: Date;
    totalBudgetPaise: number;
    approvedPaise: number;
  }>;
  snapshot: ReturnType<typeof computeFinancialSnapshot>;
  expectedPendingPaise: number;
};

/**
 * Assemble the transparent forecast inputs for an event:
 * current approved/pending spend, planned category budget and comparable
 * historical completed events.
 */
export async function loadForecastData(eventId: string, asOf = new Date()): Promise<ForecastPayload | null> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    include: { allocations: { orderBy: { name: "asc" } } },
  });
  if (!event) return null;

  const [expenses, historicalRows] = await Promise.all([
    db.expense.findMany({
      where: { eventId },
      select: {
        id: true,
        categoryId: true,
        amountPaise: true,
        status: true,
        isCorrection: true,
        correctionOfId: true,
      },
    }),
    db.event.findMany({
      where: { status: { in: ["COMPLETED", "ARCHIVED"] }, id: { not: eventId } },
      orderBy: { endDate: "desc" },
      take: HISTORY_LIMIT,
      include: {
        allocations: true,
        expenses: {
          where: { status: "VERIFIED" },
          select: {
            id: true,
            categoryId: true,
            amountPaise: true,
            status: true,
            isCorrection: true,
            correctionOfId: true,
          },
        },
      },
    }),
  ]);

  const snapshot = computeFinancialSnapshot(
    event.totalBudgetPaise,
    event.allocations.map((allocation) => ({
      id: allocation.id,
      name: allocation.name,
      allocatedPaise: allocation.allocatedPaise,
      plannedPaise: allocation.plannedPaise,
    })),
    expenses as ExpenseLike[],
  );

  const expectedByCategory = new Map<string, { amountPaise: number; count: number }>();
  for (const expense of expenses) {
    if (expense.isCorrection) continue;
    const probability = PENDING_PROBABILITY[expense.status];
    if (probability <= 0 || expense.status === "VERIFIED") continue;
    const current = expectedByCategory.get(expense.categoryId) ?? { amountPaise: 0, count: 0 };
    current.amountPaise += Math.round(expense.amountPaise * probability);
    current.count += 1;
    expectedByCategory.set(expense.categoryId, current);
  }

  const historicalEvents: HistoricalEvent[] = historicalRows.map((historyEvent) => {
    const categories = historyEvent.allocations.map((allocation) => {
      const spend = computeCategorySpend(
        [
          {
            id: allocation.id,
            name: allocation.name,
            allocatedPaise: allocation.allocatedPaise,
            plannedPaise: allocation.plannedPaise,
          },
        ],
        historyEvent.expenses
          .filter((expense) => expense.categoryId === allocation.id)
          .map((expense) => ({
            id: expense.id,
            categoryId: expense.categoryId,
            amountPaise: expense.amountPaise,
            status: "VERIFIED" as const,
            isCorrection: expense.isCorrection,
            correctionOfId: expense.correctionOfId,
          })),
      ).get(allocation.id);
      return {
        name: allocation.name,
        allocatedPaise: allocation.allocatedPaise,
        approvedPaise: spend?.approvedPaise ?? 0,
      };
    });
    return {
      id: historyEvent.id,
      name: historyEvent.name,
      startDate: historyEvent.startDate,
      endDate: historyEvent.endDate,
      totalBudgetPaise: historyEvent.totalBudgetPaise,
      approvedPaise: categories.reduce((sum, category) => sum + category.approvedPaise, 0),
      categories,
    };
  });

  const ratios = historicalCategoryRatios(historicalEvents);

  const forecastInput: ForecastInput = {
    totalBudgetPaise: event.totalBudgetPaise,
    startDate: event.startDate,
    endDate: event.endDate,
    asOf,
    categories: snapshot.categories.map((category) => {
      const expected = expectedByCategory.get(category.id);
      const historical = ratios.get(category.name);
      return {
        id: category.id,
        name: category.name,
        allocatedPaise: category.allocatedPaise,
        plannedPaise: category.plannedPaise,
        approvedPaise: category.approvedPaise,
        expectedPendingPaise: expected?.amountPaise ?? 0,
        pendingClaimCount: expected?.count ?? 0,
        historical: historical ? { averageRatio: historical.averageRatio, samples: historical.samples } : undefined,
      };
    }),
  };

  const forecast = forecastBudget(forecastInput);
  const comparison = summarizeHistoricalComparison(
    snapshot.categories.map((category) => ({
      name: category.name,
      allocatedPaise: category.allocatedPaise,
      approvedPaise: category.approvedPaise,
    })),
    historicalEvents,
  );

  return {
    forecast,
    comparison,
    historicalEvents: historicalEvents.map((historyEvent) => ({
      id: historyEvent.id,
      name: historyEvent.name,
      startDate: historyEvent.startDate,
      endDate: historyEvent.endDate,
      totalBudgetPaise: historyEvent.totalBudgetPaise,
      approvedPaise: historyEvent.approvedPaise,
    })),
    snapshot,
    expectedPendingPaise: forecast.expectedPendingPaise,
  };
}

export async function saveForecast(principal: Principal, eventId: string) {
  const access = await getEventAccess(eventId);
  if (!access) throw new Error("Event not found.");
  // Forecasts incorporate event-wide pending claims, so they are restricted to
  // administrators with review access.
  if (principal.role !== "ADMIN" || !access.canReview) {
    throw new Error("You do not have permission to run forecasts for this event.");
  }

  const payload = await loadForecastData(eventId);
  if (!payload) throw new Error("Event not found.");

  return db.$transaction(async (tx) => {
    const saved = await tx.budgetForecast.create({
      data: {
        eventId,
        method: payload.forecast.method,
        predictedFinalPaise: payload.forecast.predictedFinalPaise,
        predictedOverrunPaise: payload.forecast.predictedOverrunPaise,
        confidence: payload.forecast.confidence,
        inputs: {
          progressPercent: payload.forecast.progressPercent,
          approvedPaise: payload.forecast.approvedPaise,
          expectedPendingPaise: payload.forecast.expectedPendingPaise,
          plannedRemainingPaise: payload.forecast.plannedRemainingPaise,
          methodLabel: payload.forecast.methodLabel,
        },
        categoryForecasts: payload.forecast.categoryForecasts.map((category) => ({
          name: category.name,
          predictedPaise: category.predictedPaise,
          allocatedPaise: category.allocatedPaise,
          overrunPaise: category.predictedOverrunPaise,
        })),
        createdById: principal.id,
      },
    });

    await recordAudit(tx, {
      actorId: principal.id,
      eventId,
      action: "FORECAST_GENERATED",
      entityType: "BudgetForecast",
      entityId: saved.id,
      description: `Budget forecast generated: predicted ₹${(payload.forecast.predictedFinalPaise / 100).toLocaleString("en-IN")}.`,
      metadata: {
        method: payload.forecast.method,
        predictedOverrunPaise: payload.forecast.predictedOverrunPaise,
      },
    });

    return saved;
  });
}

export async function getLatestForecasts(eventId: string, take = 5) {
  return db.budgetForecast.findMany({
    where: { eventId },
    orderBy: { createdAt: "desc" },
    take,
  });
}
