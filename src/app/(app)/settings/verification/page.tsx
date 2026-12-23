import type { Metadata } from "next";
import { Gauge, ShieldCheck, SlidersHorizontal } from "lucide-react";

import { SettingsNav } from "@/components/settings/settings-nav";
import { Alert } from "@/components/ui/alert";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { updateVerificationRuleAction } from "@/lib/actions/rules";
import { requireAdmin } from "@/lib/auth/session";
import { RISK_THRESHOLDS } from "@/lib/constants";
import { formatINR } from "@/lib/money";
import { loadRuleConfigs } from "@/lib/services/integrity";

export const metadata: Metadata = { title: "Integrity rules" };

export default async function VerificationSettingsPage() {
  await requireAdmin();
  const rules = await loadRuleConfigs();
  const enabled = rules.filter((rule) => rule.enabled).length;
  const maxWeight = rules.filter((rule) => rule.enabled).reduce((sum, rule) => sum + rule.weight, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Integrity engine"
        title="Verification rules"
        description="Tune the explainable rules that score every submitted claim. Risk is the sum of triggered rule weights, capped at 100; a person still makes every approval decision."
      />

      <SettingsNav current="verification" isAdmin />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Rules configured" value={rules.length} hint={`${enabled} enabled`} icon={<ShieldCheck className="h-4 w-4" />} accent="indigo" />
        <StatCard label="Maximum possible score" value={maxWeight} hint="Sum of enabled weights, capped at 100" icon={<Gauge className="h-4 w-4" />} accent="amber" />
        <StatCard label="Warning threshold" value={RISK_THRESHOLDS.warning} hint="At or above → needs review" icon={<SlidersHorizontal className="h-4 w-4" />} accent="slate" />
        <StatCard label="Flag threshold" value={RISK_THRESHOLDS.flagged} hint="At or above → flagged claim" icon={<ShieldCheck className="h-4 w-4" />} accent="red" />
      </div>

      <Alert variant="info" title="Changes apply to future checks">
        Existing verification results and duplicate matches are historical evidence and are never rewritten. Use the re-run
        action on a claim to evaluate it with the current configuration; that creates a new result and is recorded in the audit
        trail.
      </Alert>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {rules.map((rule) => {
          const isLimitRule = rule.key === "TRANSACTION_LIMIT";
          return (
            <Card key={rule.key}>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle className="text-[15px]">{rule.label}</CardTitle>
                  <CardDescription>{rule.description}</CardDescription>
                </div>
                <Badge variant={rule.enabled ? "success" : "muted"}>{rule.enabled ? "Enabled" : "Disabled"}</Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline">key: {rule.key}</Badge>
                  <Badge variant="outline">weight: {rule.weight}</Badge>
                  {Object.entries(rule.params).map(([key, value]) => (
                    <Badge key={key} variant="muted">
                      {key}: {key.toLowerCase().includes("paise") ? formatINR(Number(value)) : String(value)}
                    </Badge>
                  ))}
                </div>

                <ActionForm action={updateVerificationRuleAction} submitLabel="Save rule" pendingLabel="Saving…" className="space-y-3">
                  <input type="hidden" name="key" value={rule.key} />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor={`weight-${rule.key}`}>Risk weight</Label>
                      <Input
                        id={`weight-${rule.key}`}
                        name="weight"
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        defaultValue={rule.weight}
                        required
                      />
                      <p className="text-[10.5px] text-muted-foreground">0 disables the risk contribution while keeping the rule active.</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`enabled-${rule.key}`}>Rule state</Label>
                      <label
                        htmlFor={`enabled-${rule.key}`}
                        className="flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-white px-3 text-[12.5px]"
                      >
                        <input
                          id={`enabled-${rule.key}`}
                          name="enabled"
                          type="checkbox"
                          defaultChecked={rule.enabled}
                          className="h-3.5 w-3.5 rounded border-slate-300"
                        />
                        Run this rule on new claims
                      </label>
                    </div>
                  </div>

                  {isLimitRule ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`limit-${rule.key}`}>Single-transaction review limit (₹)</Label>
                      <Input
                        id={`limit-${rule.key}`}
                        name="maxAmount"
                        type="number"
                        min={1}
                        step={1}
                        defaultValue={Math.round((rule.params.maxAmountPaise ?? 2_500_000) / 100)}
                      />
                      <p className="text-[10.5px] text-muted-foreground">
                        Claims above this amount trigger the rule. Stored internally as integer paise.
                      </p>
                    </div>
                  ) : null}
                </ActionForm>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
