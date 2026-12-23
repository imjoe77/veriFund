/**
 * Explainable predictive budget intelligence.
 *
 * The forecast blends three transparent inputs:
 *  1. A velocity / run-rate projection of approved spend over the spending window.
 *  2. A commitment baseline (approved + expected value of claims under review +
 *     planned but not yet spent category budget).
 *  3. A historical calibration derived from completed events of comparable
 *     category budget (actual spend / allocated budget), only when at least two
 *     historical samples exist.
 *
 * No arbitrary multipliers are used and every input is surfaced to the UI.
 */

export const PREP_DAYS = 14;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type ForecastCategoryInput = {
  id: string;
  name: string;
  allocatedPaise: number;
  plannedPaise: number;
  approvedPaise: number;
  expectedPendingPaise: number;
  pendingClaimCount?: number;
  historical?: {
    averageRatio: number;
    samples: number;
  };
};

export type ForecastInput = {
  totalBudgetPaise: number;
  startDate: Date;
  endDate: Date;
  asOf?: Date;
  categories: ForecastCategoryInput[];
};

export type CategoryForecast = {
  categoryId: string;
  name: string;
  allocatedPaise: number;
  plannedPaise: number;
  approvedPaise: number;
  expectedPendingPaise: number;
  plannedRemainingPaise: number;
  baselinePaise: number;
  runRatePaise: number;
  historicalEstimatePaise: number | null;
  historicalSamples: number;
  predictedPaise: number;
  predictedOverrunPaise: number;
  overrunRisk: boolean;
  confidence: "low" | "medium" | "high";
  components: Array<{ key: string; label: string; amountPaise: number; weight: number }>;
};

export type ForecastResult = {
  method: "ACTUAL_PLUS_PENDING" | "HISTORICAL_BLEND" | "BASELINE_BLEND";
  methodLabel: string;
  confidence: "low" | "medium" | "high";
  progressPercent: number;
  window: { start: Date; end: Date; asOf: Date; prepDays: number };
  totalBudgetPaise: number;
  approvedPaise: number;
  expectedPendingPaise: number;
  plannedRemainingPaise: number;
  predictedFinalPaise: number;
  predictedOverrunPaise: number;
  remainingBudgetPaise: number;
  categoryForecasts: CategoryForecast[];
  overrunCategories: CategoryForecast[];
  historicalSampleEvents: number;
  recommendations: string[];
  inputs: Array<{ label: string; value: string; detail: string }>;
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value);
}

function formatRupees(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
}

export function computeSpendingWindow(startDate: Date, endDate: Date, asOf = new Date()) {
  const windowStart = new Date(startDate.getTime() - PREP_DAYS * DAY_MS);
  const windowEnd = new Date(endDate.getTime());
  let progress: number;
  if (asOf.getTime() >= windowEnd.getTime()) {
    progress = 1;
  } else if (asOf.getTime() <= windowStart.getTime()) {
    progress = 0.05;
  } else {
    progress = (asOf.getTime() - windowStart.getTime()) / (windowEnd.getTime() - windowStart.getTime());
  }
  return {
    start: windowStart,
    end: windowEnd,
    asOf,
    prepDays: PREP_DAYS,
    progress: clamp(progress, 0.05, 1),
  };
}

export function forecastBudget(input: ForecastInput): ForecastResult {
  const asOf = input.asOf ?? new Date();
  const window = computeSpendingWindow(input.startDate, input.endDate, asOf);
  const progress = window.progress;
  const isComplete = asOf.getTime() >= input.endDate.getTime();

  const categoryForecasts: CategoryForecast[] = input.categories.map((category) => {
    const plannedRemaining = Math.max(
      0,
      category.plannedPaise - category.approvedPaise - category.expectedPendingPaise,
    );
    const baseline = category.approvedPaise + category.expectedPendingPaise + plannedRemaining;
    const runRate = category.approvedPaise > 0 ? round(category.approvedPaise / progress) : 0;
    const historical =
      category.historical && category.historical.samples >= 2
        ? round(category.allocatedPaise * category.historical.averageRatio)
        : null;

    const components: CategoryForecast["components"] = [];
    let predicted: number;
    let method: ForecastResult["method"];

    if (isComplete) {
      predicted = category.approvedPaise + category.expectedPendingPaise;
      method = "ACTUAL_PLUS_PENDING";
      components.push(
        { key: "approved", label: "Approved spend", amountPaise: category.approvedPaise, weight: 1 },
        {
          key: "pending",
          label: "Expected pending claims",
          amountPaise: category.expectedPendingPaise,
          weight: 1,
        },
      );
    } else {
      const weighted: Array<{ key: string; label: string; amountPaise: number; weight: number }> = [];
      // Run-rate extrapolation is only meaningful once a reasonable share of the
      // spending window has elapsed. Before that, commitments and plans dominate.
      if (runRate > 0 && progress >= 0.15) {
        weighted.push({ key: "runRate", label: "Run-rate projection", amountPaise: runRate, weight: 0.55 });
      }
      weighted.push({ key: "baseline", label: "Commitment baseline", amountPaise: baseline, weight: 0.45 });
      if (historical !== null) {
        weighted.push({
          key: "historical",
          label: "Historical category calibration",
          amountPaise: historical,
          weight: 0.3,
        });
      }
      const totalWeight = weighted.reduce((sum, item) => sum + item.weight, 0);
      predicted = round(
        weighted.reduce((sum, item) => sum + item.amountPaise * item.weight, 0) / totalWeight,
      );
      predicted = Math.max(predicted, category.approvedPaise + category.expectedPendingPaise);
      method = historical !== null ? "HISTORICAL_BLEND" : "BASELINE_BLEND";
      components.push(...weighted);
    }

    const predictedOverrun = Math.max(0, predicted - category.allocatedPaise);
    return {
      categoryId: category.id,
      name: category.name,
      allocatedPaise: category.allocatedPaise,
      plannedPaise: category.plannedPaise,
      approvedPaise: category.approvedPaise,
      expectedPendingPaise: category.expectedPendingPaise,
      plannedRemainingPaise: plannedRemaining,
      baselinePaise: baseline,
      runRatePaise: runRate,
      historicalEstimatePaise: historical,
      historicalSamples: category.historical?.samples ?? 0,
      predictedPaise: predicted,
      predictedOverrunPaise: predictedOverrun,
      overrunRisk: predictedOverrun > 0,
      confidence: isComplete
        ? "high"
        : progress >= 0.7 && historical !== null
          ? "high"
          : progress >= 0.4
            ? "medium"
            : "low",
      components,
    };
  });

  const approvedPaise = categoryForecasts.reduce((sum, item) => sum + item.approvedPaise, 0);
  const expectedPending = categoryForecasts.reduce((sum, item) => sum + item.expectedPendingPaise, 0);
  const plannedRemaining = categoryForecasts.reduce((sum, item) => sum + item.plannedRemainingPaise, 0);
  const predictedFinal = categoryForecasts.reduce((sum, item) => sum + item.predictedPaise, 0);
  const predictedOverrun = Math.max(0, predictedFinal - input.totalBudgetPaise);
  const overrunCategories = categoryForecasts
    .filter((category) => category.overrunRisk)
    .sort((a, b) => b.predictedOverrunPaise - a.predictedOverrunPaise);

  const historicalSamples = categoryForecasts.reduce(
    (max, category) => Math.max(max, category.historicalSamples),
    0,
  );
  const method: ForecastResult["method"] = isComplete
    ? "ACTUAL_PLUS_PENDING"
    : categoryForecasts.some((category) => category.historicalEstimatePaise !== null)
      ? "HISTORICAL_BLEND"
      : "BASELINE_BLEND";

  const confidence: ForecastResult["confidence"] =
    method === "ACTUAL_PLUS_PENDING"
      ? "high"
      : progress >= 0.6 && method === "HISTORICAL_BLEND"
        ? "high"
        : progress >= 0.35
          ? "medium"
          : "low";

  const recommendations: string[] = [];
  if (predictedOverrun > 0) {
    recommendations.push(
      `Predicted final spend is ${formatRupees(predictedOverrun)} above the event budget. Freeze discretionary spending until the overrun is reviewed.`,
    );
    for (const category of overrunCategories.slice(0, 3)) {
      recommendations.push(
        `Review ${category.name}: predicted ${formatRupees(category.predictedPaise)} against an allocation of ${formatRupees(category.allocatedPaise)} (${formatRupees(category.predictedOverrunPaise)} over). Consider reducing planned purchases or requesting an approved reallocation.`,
      );
    }
  } else {
    const headroom = input.totalBudgetPaise - predictedFinal;
    recommendations.push(
      `Predicted spend is within budget with ${formatRupees(headroom)} of headroom. Keep this amount as contingency for last-minute purchases.`,
    );
  }
  if (expectedPending > 0) {
    recommendations.push(
      `Pending claims carry about ${formatRupees(expectedPending)} of expected value. Clearing the review queue will sharpen the forecast.`,
    );
  }
  if (method === "BASELINE_BLEND") {
    recommendations.push(
      "Not enough comparable completed events exist for historical calibration, so this forecast uses the current spend, pending commitments and planned budget only.",
    );
  }
  if (plannedRemaining > 0) {
    recommendations.push(
      `${formatRupees(plannedRemaining)} of planned category spend has not been submitted yet and is included in the prediction.`,
    );
  }

  const inputs: ForecastResult["inputs"] = [
    {
      label: "Spending window progress",
      value: `${Math.round(progress * 100)}%`,
      detail: `Preparation starts ${PREP_DAYS} days before the event. Approved spend is ${formatRupees(approvedPaise)}.`,
    },
    {
      label: "Commitment baseline",
      value: formatRupees(approvedPaise + expectedPending + plannedRemaining),
      detail: `Approved ${formatRupees(approvedPaise)} + expected pending ${formatRupees(expectedPending)} + planned remaining ${formatRupees(plannedRemaining)}.`,
    },
    {
      label: "Run-rate projection",
      value: progress >= 0.15 ? formatRupees(round(approvedPaise / progress)) : "Not applied yet",
      detail:
        progress >= 0.15
          ? `Approved spend divided by ${Math.round(progress * 100)}% of the spending window.`
          : "Less than 15% of the spending window has elapsed, so a run-rate would be unreliable. Commitments and planned budget are used instead.",
    },
    {
      label: "Historical calibration",
      value: method === "HISTORICAL_BLEND" ? "Applied" : "Not available",
      detail:
        method === "HISTORICAL_BLEND"
          ? `Derived from completed events with comparable category budgets (up to ${historicalSamples} samples per category).`
          : "At least two completed events with comparable category allocations are required for historical calibration.",
    },
  ];

  return {
    method,
    methodLabel:
      method === "HISTORICAL_BLEND"
        ? "Run-rate + commitments + historical calibration"
        : method === "ACTUAL_PLUS_PENDING"
          ? "Actual spend + pending claims (event complete)"
          : "Run-rate + commitments (baseline, limited history)",
    confidence,
    progressPercent: Math.round(progress * 100),
    window,
    totalBudgetPaise: input.totalBudgetPaise,
    approvedPaise,
    expectedPendingPaise: expectedPending,
    plannedRemainingPaise: plannedRemaining,
    predictedFinalPaise: predictedFinal,
    predictedOverrunPaise: predictedOverrun,
    remainingBudgetPaise: input.totalBudgetPaise - approvedPaise,
    categoryForecasts,
    overrunCategories,
    historicalSampleEvents: historicalSamples,
    recommendations,
    inputs,
  };
}

export type HistoricalEventCategory = { name: string; allocatedPaise: number; approvedPaise: number };

export type HistoricalEvent = {
  id: string;
  name: string;
  startDate: Date;
  endDate: Date;
  totalBudgetPaise: number;
  approvedPaise: number;
  categories: HistoricalEventCategory[];
};

export type HistoricalComparisonRow = {
  categoryName: string;
  currentAllocatedPaise: number;
  currentApprovedPaise: number;
  historicalAverageAllocatedPaise: number | null;
  historicalAverageApprovedPaise: number | null;
  deviationPercent: number | null;
  samples: number;
};

/**
 * Compare the current event with completed historical events. Averages are only
 * reported for categories that appear in at least one past event; insufficient
 * data is surfaced instead of fabricated comparisons.
 */
export function summarizeHistoricalComparison(
  current: HistoricalEventCategory[],
  history: HistoricalEvent[],
): { rows: HistoricalComparisonRow[]; comparableEvents: number; hasEnoughHistory: boolean } {
  const rows: HistoricalComparisonRow[] = current.map((category) => {
    const matching = history
      .map((event) => event.categories.find((item) => item.name === category.name))
      .filter((item): item is HistoricalEventCategory => Boolean(item));
    const samples = matching.length;
    if (samples === 0) {
      return {
        categoryName: category.name,
        currentAllocatedPaise: category.allocatedPaise,
        currentApprovedPaise: category.approvedPaise,
        historicalAverageAllocatedPaise: null,
        historicalAverageApprovedPaise: null,
        deviationPercent: null,
        samples: 0,
      };
    }
    const avgAllocated = round(matching.reduce((sum, item) => sum + item.allocatedPaise, 0) / samples);
    const avgApproved = round(matching.reduce((sum, item) => sum + item.approvedPaise, 0) / samples);
    const deviation =
      avgApproved === 0
        ? null
        : Math.round(((category.approvedPaise - avgApproved) / avgApproved) * 1000) / 10;
    return {
      categoryName: category.name,
      currentAllocatedPaise: category.allocatedPaise,
      currentApprovedPaise: category.approvedPaise,
      historicalAverageAllocatedPaise: avgAllocated,
      historicalAverageApprovedPaise: avgApproved,
      deviationPercent: deviation,
      samples,
    };
  });

  return {
    rows,
    comparableEvents: history.length,
    hasEnoughHistory: history.length >= 2,
  };
}

/** Build per-category historical ratios (actual spend / allocation) for calibration. */
export function historicalCategoryRatios(
  history: HistoricalEvent[],
): Map<string, { averageRatio: number; samples: number }> {
  const ratios = new Map<string, number[]>();
  for (const event of history) {
    for (const category of event.categories) {
      if (category.allocatedPaise <= 0) continue;
      const ratio = category.approvedPaise / category.allocatedPaise;
      const list = ratios.get(category.name) ?? [];
      list.push(ratio);
      ratios.set(category.name, list);
    }
  }
  const output = new Map<string, { averageRatio: number; samples: number }>();
  for (const [name, values] of ratios) {
    output.set(name, {
      averageRatio: values.reduce((sum, value) => sum + value, 0) / values.length,
      samples: values.length,
    });
  }
  return output;
}
