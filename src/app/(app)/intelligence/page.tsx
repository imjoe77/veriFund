import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlertTriangle, BarChart3, CalendarRange, CheckCircle2, History, Lightbulb, Save, Target, TrendingUp } from "lucide-react";

import { ForecastChart } from "@/components/charts/finance-charts";
import { EventFilter } from "@/components/shared/filters";
import { ActionForm } from "@/components/ui/action-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Progress } from "@/components/ui/progress";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { runForecastAction } from "@/lib/actions/forecast";
import { getAccessibleEvents } from "@/lib/auth/access";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatRelative } from "@/lib/dates";
import { formatCompactINR, formatINR } from "@/lib/money";
import { getLatestForecasts, loadForecastData } from "@/lib/services/forecast";
import { pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Budget intelligence" };

export default async function IntelligencePage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string }>;
}) {
  const principal = await requireUser();
  // Forecasts incorporate event-wide pending and flagged claims, which are
  // administrator-only review data. Organizers and viewers use reports instead.
  if (principal.role !== "ADMIN") redirect("/reports?denied=intelligence");
  const { eventId } = await searchParams;
  const events = await getAccessibleEvents(principal);

  if (events.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Intelligence" title="Budget intelligence" />
        <EmptyState title="No events available" description="Forecasts appear once you have access to an event." icon={<BarChart3 className="h-5 w-5" />} />
      </div>
    );
  }

  const selected = events.find((event) => event.id === eventId) ?? events.find((event) => event.status === "ACTIVE") ?? events[0];
  const [payload, saved] = await Promise.all([loadForecastData(selected.id), getLatestForecasts(selected.id, 6)]);
  if (!payload) notFound();

  const { forecast, comparison, historicalEvents, snapshot } = payload;
  const overrun = forecast.predictedOverrunPaise > 0;
  const chartData = forecast.categoryForecasts.map((category) => ({
    name: category.name,
    approved: category.approvedPaise,
    pending: category.expectedPendingPaise,
    predicted: category.predictedPaise,
    allocated: category.allocatedPaise,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Predictive budget intelligence"
        title={`Forecast — ${selected.name}`}
        description="An explainable projection that blends approved spend, expected pending claims, planned category budget and comparable completed events. Every input is shown below."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href={`/events/${selected.id}`}>Event overview</Link>
            </Button>
            <ActionForm action={runForecastAction} submitLabel="Save forecast" submitVariant="default" className="space-y-0">
              <input type="hidden" name="eventId" value={selected.id} />
            </ActionForm>
          </>
        }
      />

      <Card>
        <CardContent className="p-4">
          <EventFilter events={events} eventId={selected.id} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Predicted final spend"
          value={formatCompactINR(forecast.predictedFinalPaise)}
          hint={`Against a budget of ${formatINR(forecast.totalBudgetPaise)}`}
          icon={<Target className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label={overrun ? "Predicted overrun" : "Predicted headroom"}
          value={formatCompactINR(overrun ? forecast.predictedOverrunPaise : forecast.totalBudgetPaise - forecast.predictedFinalPaise)}
          hint={`${forecast.methodLabel}`}
          icon={overrun ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          accent={overrun ? "red" : "emerald"}
        />
        <StatCard
          label="Forecast confidence"
          value={forecast.confidence.toUpperCase()}
          hint={`${forecast.progressPercent}% of spending window elapsed`}
          icon={<TrendingUp className="h-4 w-4" />}
          accent={forecast.confidence === "high" ? "emerald" : forecast.confidence === "medium" ? "amber" : "slate"}
        />
        <StatCard
          label="Committed today"
          value={formatCompactINR(forecast.approvedPaise + forecast.expectedPendingPaise)}
          hint={`Approved ${formatINR(forecast.approvedPaise)} + expected pending ${formatINR(forecast.expectedPendingPaise)}`}
          icon={<BarChart3 className="h-4 w-4" />}
          accent="slate"
        />
      </div>

      {overrun ? (
        <Alert variant="danger" title="The forecast predicts an overrun">
          Predicted final spend is {formatINR(forecast.predictedOverrunPaise)} above the event budget. Review the overrun categories below before approving more discretionary spend.
        </Alert>
      ) : (
        <Alert variant="success" title="The forecast is within budget">
          Around {formatINR(forecast.totalBudgetPaise - forecast.predictedFinalPaise)} of headroom remains at the predicted final spend. Keep it as contingency and watch pending commitments.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Category forecast</CardTitle>
            <CardDescription>Approved and expected pending spend with the predicted final line against each allocation.</CardDescription>
          </CardHeader>
          <CardContent>
            {chartData.length > 0 ? (
              <ForecastChart data={chartData} />
            ) : (
              <p className="py-12 text-center text-sm text-muted-foreground">Allocate a category budget to generate a forecast.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Lightbulb className="h-4 w-4 text-amber-500" /> Explainable inputs
            </CardTitle>
            <CardDescription>No black-box multipliers. This is exactly what fed the prediction.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {forecast.inputs.map((input) => (
              <div key={input.label} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[12px] font-semibold">{input.label}</p>
                  <Badge variant="outline">{input.value}</Badge>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-muted-foreground">{input.detail}</p>
              </div>
            ))}
            <div className="rounded-lg bg-muted/60 p-3 text-[11.5px] text-muted-foreground">
              Spending window: {formatDate(forecast.window.start, "d MMM yyyy")} – {formatDate(forecast.window.end, "d MMM yyyy")}
              {` (${forecast.window.prepDays} days of preparation before the event). As of ${formatDate(forecast.window.asOf, "d MMM yyyy")}.`}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Category-level evidence</CardTitle>
          <CardDescription>How each category prediction was assembled. Historical calibration is applied only with at least two comparable samples.</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Allocated</TableHead>
                <TableHead className="text-right">Approved</TableHead>
                <TableHead className="text-right">Expected pending</TableHead>
                <TableHead className="text-right">Predicted</TableHead>
                <TableHead className="text-right">Overrun</TableHead>
                <TableHead>Confidence</TableHead>
                <TableHead className="text-right">History</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forecast.categoryForecasts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                    No categories to forecast.
                  </TableCell>
                </TableRow>
              ) : (
                forecast.categoryForecasts.map((category) => (
                  <TableRow key={category.categoryId}>
                    <TableCell>
                      <p className="font-medium">{category.name}</p>
                      <details className="mt-0.5">
                        <summary className="cursor-pointer text-[10.5px] text-muted-foreground hover:text-foreground">Model components</summary>
                        <ul className="mt-1 space-y-0.5 text-[10.5px] text-muted-foreground">
                          {category.components.map((component) => (
                            <li key={component.key}>
                              {component.label}: {formatINR(component.amountPaise)} (weight {component.weight})
                            </li>
                          ))}
                        </ul>
                      </details>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(category.allocatedPaise)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(category.approvedPaise)}</TableCell>
                    <TableCell className="text-right tabular-nums text-amber-700">{formatINR(category.expectedPendingPaise)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatINR(category.predictedPaise)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${category.predictedOverrunPaise > 0 ? "font-medium text-red-600" : "text-emerald-700"}`}>
                      {category.predictedOverrunPaise > 0 ? formatINR(category.predictedOverrunPaise) : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={category.confidence === "high" ? "success" : category.confidence === "medium" ? "warning" : "muted"}>{category.confidence}</Badge>
                    </TableCell>
                    <TableCell className="text-right text-[11px] text-muted-foreground">
                      {category.historicalSamples > 0 ? pluralize(category.historicalSamples, "sample") : "No history"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recommendations</CardTitle>
            <CardDescription>Derived directly from the forecast inputs above.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {forecast.recommendations.map((recommendation) => (
              <p key={recommendation} className="flex gap-2 rounded-lg border p-3 text-[12.5px] leading-relaxed">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /> {recommendation}
              </p>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Historical calibration</CardTitle>
            <CardDescription>
              {comparison.hasEnoughHistory
                ? `${pluralize(comparison.comparableEvents, "completed event")} with comparable categories.`
                : `${pluralize(comparison.comparableEvents, "completed event")} available — at least two are needed for calibration.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-2.5 first:pl-5">Category</TableHead>
                  <TableHead className="px-2.5 text-right">Current approved</TableHead>
                  <TableHead className="px-2.5 text-right">Historical average</TableHead>
                  <TableHead className="px-2.5 text-right last:pr-5">Deviation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {comparison.rows.map((row) => (
                  <TableRow key={row.categoryName}>
                    <TableCell className="px-2.5 text-[12.5px] first:pl-5">{row.categoryName}</TableCell>
                    <TableCell className="px-2.5 text-right tabular-nums">{formatINR(row.currentApprovedPaise)}</TableCell>
                    <TableCell className="px-2.5 text-right tabular-nums text-muted-foreground">
                      {row.historicalAverageApprovedPaise === null ? "—" : formatINR(row.historicalAverageApprovedPaise)}
                    </TableCell>
                    <TableCell className="px-2.5 text-right last:pr-5">
                      {row.deviationPercent === null ? (
                        <span className="text-[11px] text-muted-foreground">—</span>
                      ) : (
                        <Badge variant={row.deviationPercent > 25 ? "danger" : row.deviationPercent > 10 ? "warning" : "success"}>
                          {row.deviationPercent > 0 ? "+" : ""}
                          {row.deviationPercent}%
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <History className="h-4 w-4" /> Comparable events
            </CardTitle>
            <CardDescription>Completed or archived events used for calibration.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {historicalEvents.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted-foreground">No completed events yet. The forecast uses baseline commitments only.</p>
            ) : (
              <ul className="divide-y">
                {historicalEvents.map((event) => {
                  const variance = event.approvedPaise - event.totalBudgetPaise;
                  return (
                    <li key={event.id} className="flex items-center gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium">{event.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDate(event.startDate, "d MMM yyyy")} – {formatDate(event.endDate, "d MMM yyyy")}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[12px] font-medium tabular-nums">{formatINR(event.approvedPaise)}</p>
                        <p className={`text-[10.5px] tabular-nums ${variance > 0 ? "text-red-600" : "text-emerald-700"}`}>
                          {variance > 0 ? `${formatINR(variance)} over` : `${formatINR(-variance)} under`}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <Save className="h-4 w-4" /> Saved forecasts
            </CardTitle>
            <CardDescription>Snapshots make the prediction auditable after the fact.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {saved.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-muted-foreground">No forecast has been saved for this event.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead className="text-right">Predicted</TableHead>
                    <TableHead className="text-right">Overrun</TableHead>
                    <TableHead>Method</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saved.map((forecastRow) => (
                    <TableRow key={forecastRow.id}>
                      <TableCell className="text-[11.5px] text-muted-foreground">{formatRelative(forecastRow.createdAt)}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatINR(forecastRow.predictedFinalPaise)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${forecastRow.predictedOverrunPaise > 0 ? "text-red-600" : "text-emerald-700"}`}>
                        {forecastRow.predictedOverrunPaise > 0 ? formatINR(forecastRow.predictedOverrunPaise) : "—"}
                      </TableCell>
                      <TableCell className="text-[11px] text-muted-foreground">{forecastRow.method.replaceAll("_", " ").toLowerCase()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <div className="mt-3 flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-[11.5px] text-muted-foreground">
              <CalendarRange className="h-3.5 w-3.5" />
              Snapshot {snapshot.categories.length} categories · {forecast.methodLabel}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
