import { describe, expect, it } from "vitest";

import {
  computeSpendingWindow,
  forecastBudget,
  historicalCategoryRatios,
  summarizeHistoricalComparison,
  type ForecastCategoryInput,
  type HistoricalEvent,
} from "@/lib/intelligence/forecast";

const START = new Date("2026-01-01T00:00:00.000Z");
const END = new Date("2026-01-31T00:00:00.000Z");

function category(overrides: Partial<ForecastCategoryInput> = {}): ForecastCategoryInput {
  return {
    id: "cat",
    name: "Venue",
    allocatedPaise: 100_000,
    plannedPaise: 100_000,
    approvedPaise: 0,
    expectedPendingPaise: 0,
    ...overrides,
  };
}

describe("computeSpendingWindow", () => {
  it("includes a 14 day preparation window and clamps progress", () => {
    const before = computeSpendingWindow(START, END, new Date("2025-01-01T00:00:00.000Z"));
    expect(before.progress).toBe(0.05);
    expect(before.start.toISOString()).toBe("2025-12-18T00:00:00.000Z");

    const after = computeSpendingWindow(START, END, new Date("2026-02-15T00:00:00.000Z"));
    expect(after.progress).toBe(1);
  });
});

describe("forecastBudget", () => {
  it("uses actual plus pending spend once the event is complete", () => {
    const result = forecastBudget({
      totalBudgetPaise: 200_000,
      startDate: START,
      endDate: END,
      asOf: new Date("2026-02-01T00:00:00.000Z"),
      categories: [category({ approvedPaise: 40_000, expectedPendingPaise: 5_000, plannedPaise: 80_000 })],
    });

    expect(result.method).toBe("ACTUAL_PLUS_PENDING");
    expect(result.confidence).toBe("high");
    expect(result.predictedFinalPaise).toBe(45_000);
    expect(result.predictedOverrunPaise).toBe(0);
    expect(result.categoryForecasts[0].plannedRemainingPaise).toBe(35_000);
    expect(result.categoryForecasts[0].predictedPaise).toBe(45_000);
  });

  it("does not apply a run-rate before 15% of the spending window has elapsed", () => {
    const result = forecastBudget({
      totalBudgetPaise: 200_000,
      startDate: START,
      endDate: END,
      // Exactly at the start of the preparation window -> 5% progress.
      asOf: new Date("2025-12-18T00:00:00.000Z"),
      categories: [
        category({ approvedPaise: 10_000, expectedPendingPaise: 4_000, plannedPaise: 50_000 }),
      ],
    });

    const forecast = result.categoryForecasts[0];
    expect(result.progressPercent).toBe(5);
    expect(forecast.runRatePaise).toBe(200_000);
    expect(forecast.components.map((item) => item.key)).toEqual(["baseline"]);
    // Only the commitment baseline is weighted: 50,000 (planned) is the ceiling.
    expect(forecast.predictedPaise).toBe(50_000);
    expect(result.method).toBe("BASELINE_BLEND");
    expect(result.inputs[2].value).toBe("Not applied yet");
  });

  it("blends run-rate with commitments halfway through the window", () => {
    const result = forecastBudget({
      totalBudgetPaise: 60_000,
      startDate: START,
      endDate: END,
      // 22 of 44 days through the preparation + event window.
      asOf: new Date("2026-01-09T00:00:00.000Z"),
      categories: [category({ allocatedPaise: 50_000, plannedPaise: 100_000, approvedPaise: 20_000 })],
    });

    const forecast = result.categoryForecasts[0];
    expect(result.progressPercent).toBe(50);
    expect(forecast.runRatePaise).toBe(40_000);
    // 40,000 * 0.55 + 100,000 * 0.45 = 67,000
    expect(forecast.baselinePaise).toBe(100_000);
    expect(forecast.predictedPaise).toBe(67_000);
    expect(forecast.predictedOverrunPaise).toBe(17_000);
    expect(forecast.overrunRisk).toBe(true);
    expect(result.overrunCategories).toHaveLength(1);
    expect(result.predictedOverrunPaise).toBe(7_000);
    expect(result.recommendations[0]).toContain("above the event budget");
  });

  it("applies historical calibration only when at least two samples exist", () => {
    const withHistory = forecastBudget({
      totalBudgetPaise: 200_000,
      startDate: START,
      endDate: END,
      asOf: new Date("2026-01-09T00:00:00.000Z"),
      categories: [
        category({
          plannedPaise: 120_000,
          approvedPaise: 30_000,
          historical: { averageRatio: 1.2, samples: 2 },
        }),
      ],
    });

    const forecast = withHistory.categoryForecasts[0];
    expect(withHistory.method).toBe("HISTORICAL_BLEND");
    expect(forecast.historicalEstimatePaise).toBe(120_000);
    expect(forecast.components.map((item) => item.key)).toContain("historical");
    // (60,000*0.55 + 120,000*0.45 + 120,000*0.3) / 1.3 = 94,615.38 -> 94,615
    expect(forecast.predictedPaise).toBe(94_615);

    const singleSample = forecastBudget({
      totalBudgetPaise: 200_000,
      startDate: START,
      endDate: END,
      asOf: new Date("2026-01-09T00:00:00.000Z"),
      categories: [
        category({
          plannedPaise: 120_000,
          approvedPaise: 30_000,
          historical: { averageRatio: 1.2, samples: 1 },
        }),
      ],
    });

    expect(singleSample.method).toBe("BASELINE_BLEND");
    expect(singleSample.categoryForecasts[0].historicalEstimatePaise).toBeNull();
    expect(singleSample.categoryForecasts[0].historicalSamples).toBe(1);
  });

  it("reports an overrun when predicted category spend exceeds the total budget", () => {
    const result = forecastBudget({
      totalBudgetPaise: 100_000,
      startDate: START,
      endDate: END,
      asOf: new Date("2026-02-01T00:00:00.000Z"),
      categories: [
        category({ id: "a", name: "Venue", allocatedPaise: 100_000, approvedPaise: 60_000 }),
        category({ id: "b", name: "Food", allocatedPaise: 100_000, approvedPaise: 50_000 }),
      ],
    });

    expect(result.predictedFinalPaise).toBe(110_000);
    expect(result.predictedOverrunPaise).toBe(10_000);
    expect(result.remainingBudgetPaise).toBe(-10_000);
    expect(result.recommendations[0]).toContain("₹100");
  });

  it("reports headroom when predicted spend is within budget", () => {
    const result = forecastBudget({
      totalBudgetPaise: 200_000,
      startDate: START,
      endDate: END,
      asOf: new Date("2026-02-01T00:00:00.000Z"),
      categories: [category({ approvedPaise: 50_000 })],
    });

    expect(result.predictedOverrunPaise).toBe(0);
    expect(result.recommendations[0]).toContain("headroom");
  });
});

describe("summarizeHistoricalComparison", () => {
  const history: HistoricalEvent[] = [
    {
      id: "h1",
      name: "Past Fest 2025",
      startDate: new Date("2025-01-01"),
      endDate: new Date("2025-01-03"),
      totalBudgetPaise: 200_000,
      approvedPaise: 180_000,
      categories: [
        { name: "Venue", allocatedPaise: 100_000, approvedPaise: 80_000 },
        { name: "Food", allocatedPaise: 100_000, approvedPaise: 90_000 },
      ],
    },
    {
      id: "h2",
      name: "Past Fest 2024",
      startDate: new Date("2024-01-01"),
      endDate: new Date("2024-01-03"),
      totalBudgetPaise: 200_000,
      approvedPaise: 170_000,
      categories: [
        { name: "Venue", allocatedPaise: 80_000, approvedPaise: 100_000 },
        { name: "Food", allocatedPaise: 100_000, approvedPaise: 70_000 },
      ],
    },
  ];

  it("averages matching historical categories and reports deviation", () => {
    const result = summarizeHistoricalComparison(
      [
        { name: "Venue", allocatedPaise: 120_000, approvedPaise: 90_000 },
        { name: "Food", allocatedPaise: 100_000, approvedPaise: 80_000 },
        { name: "Security", allocatedPaise: 20_000, approvedPaise: 10_000 },
      ],
      history,
    );

    const venue = result.rows.find((row) => row.categoryName === "Venue")!;
    expect(venue.samples).toBe(2);
    expect(venue.historicalAverageAllocatedPaise).toBe(90_000);
    expect(venue.historicalAverageApprovedPaise).toBe(90_000);
    expect(venue.deviationPercent).toBe(0);

    const food = result.rows.find((row) => row.categoryName === "Food")!;
    expect(food.historicalAverageApprovedPaise).toBe(80_000);
    expect(food.deviationPercent).toBe(0);

    const security = result.rows.find((row) => row.categoryName === "Security")!;
    expect(security.samples).toBe(0);
    expect(security.historicalAverageApprovedPaise).toBeNull();
    expect(security.deviationPercent).toBeNull();

    expect(result.comparableEvents).toBe(2);
    expect(result.hasEnoughHistory).toBe(true);
  });

  it("does not claim enough history from a single event", () => {
    const result = summarizeHistoricalComparison(
      [{ name: "Venue", allocatedPaise: 100_000, approvedPaise: 50_000 }],
      [history[0]],
    );
    expect(result.comparableEvents).toBe(1);
    expect(result.hasEnoughHistory).toBe(false);
  });
});

describe("historicalCategoryRatios", () => {
  it("computes actual/allocation ratios and skips empty allocations", () => {
    const ratios = historicalCategoryRatios([
      {
        id: "a",
        name: "A",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2025-01-02"),
        totalBudgetPaise: 200_000,
        approvedPaise: 180_000,
        categories: [
          { name: "Food", allocatedPaise: 100_000, approvedPaise: 80_000 },
          { name: "Empty", allocatedPaise: 0, approvedPaise: 10_000 },
        ],
      },
      {
        id: "b",
        name: "B",
        startDate: new Date("2024-01-01"),
        endDate: new Date("2024-01-02"),
        totalBudgetPaise: 200_000,
        approvedPaise: 150_000,
        categories: [{ name: "Food", allocatedPaise: 50_000, approvedPaise: 50_000 }],
      },
    ]);

    expect(ratios.get("Food")).toEqual({ averageRatio: 0.9, samples: 2 });
    expect(ratios.has("Empty")).toBe(false);
  });
});
