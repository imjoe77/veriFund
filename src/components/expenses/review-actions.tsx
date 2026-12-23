import Link from "next/link";
import { CheckCircle2, PencilLine, RotateCcw, XCircle } from "lucide-react";

import { ActionDialog } from "@/components/ui/action-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { correctExpenseAction, reviewExpenseAction } from "@/lib/actions/expenses";
import { formatINR, paiseToRupeeString } from "@/lib/money";

export function ReviewActions({
  expenseId,
  reference,
  status,
  amountPaise,
  canReview,
  canEdit,
  isCorrection,
  settlementStatus,
  editHref,
}: {
  expenseId: string;
  reference: string;
  status: string;
  amountPaise: number;
  canReview: boolean;
  canEdit: boolean;
  isCorrection: boolean;
  settlementStatus?: string | null;
  editHref?: string;
}) {
  const openForReview = status === "PENDING" || status === "UNDER_REVIEW" || status === "FLAGGED";
  const correctable = status === "VERIFIED" && !isCorrection && settlementStatus !== "PAID";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canReview && openForReview ? (
        <>
          <ActionDialog
            trigger={
              <Button size="sm" variant="emerald">
                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
              </Button>
            }
            title={`Approve ${reference}?`}
            description={`Approving posts ${formatINR(amountPaise)} to the append-only ledger and creates a pending reimbursement settlement. This cannot be undone; use a correction record if the amount is wrong.`}
            action={reviewExpenseAction}
            submitLabel="Approve & post to ledger"
            submitVariant="emerald"
          >
            <input type="hidden" name="expenseId" value={expenseId} />
            <input type="hidden" name="decision" value="APPROVE" />
            {status === "FLAGGED" ? (
              <Alert variant="warning" title="This claim is flagged">
                The integrity engine raised concerns. Your approval is recorded in the audit trail along with any note you add.
              </Alert>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor={`approve-notes-${expenseId}`}>Review note (optional)</Label>
              <Textarea id={`approve-notes-${expenseId}`} name="notes" rows={2} placeholder="What did you verify?" maxLength={1000} />
            </div>
          </ActionDialog>

          <ActionDialog
            trigger={
              <Button size="sm" variant="outline">
                <PencilLine className="h-3.5 w-3.5" /> Request correction
              </Button>
            }
            title={`Request a correction on ${reference}`}
            description="The claim moves to Under review. The submitter can edit and resubmit it. No ledger entry is created."
            action={reviewExpenseAction}
            submitLabel="Request correction"
          >
            <input type="hidden" name="expenseId" value={expenseId} />
            <input type="hidden" name="decision" value="REQUEST_CORRECTION" />
            <div className="space-y-1.5">
              <Label htmlFor={`correction-notes-${expenseId}`}>What needs to change?</Label>
              <Textarea
                id={`correction-notes-${expenseId}`}
                name="notes"
                rows={3}
                required
                maxLength={1000}
                placeholder="e.g. The invoice total is ₹4,200, not ₹5,200. Attach the corrected bill."
              />
            </div>
          </ActionDialog>

          <ActionDialog
            trigger={
              <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50 hover:text-red-800">
                <XCircle className="h-3.5 w-3.5" /> Reject
              </Button>
            }
            title={`Reject ${reference}?`}
            description="Rejected claims are immutable and never reach the ledger. The submitter will see your reason."
            action={reviewExpenseAction}
            submitLabel="Reject expense"
            submitVariant="destructive"
          >
            <input type="hidden" name="expenseId" value={expenseId} />
            <input type="hidden" name="decision" value="REJECT" />
            <div className="space-y-1.5">
              <Label htmlFor={`reject-notes-${expenseId}`}>Reason for rejection</Label>
              <Textarea id={`reject-notes-${expenseId}`} name="notes" rows={3} required maxLength={1000} placeholder="Explain what is wrong with this claim." />
            </div>
          </ActionDialog>
        </>
      ) : null}

      {canReview && correctable ? (
        <ActionDialog
          trigger={
            <Button size="sm" variant="outline">
              <RotateCcw className="h-3.5 w-3.5" /> Record correction
            </Button>
          }
          title={`Correct ${reference}`}
          description="The original expense and its ledger entry stay untouched. A new immutable correction record and a delta ledger entry are appended."
          action={correctExpenseAction}
          submitLabel="Record correction"
        >
          <input type="hidden" name="expenseId" value={expenseId} />
          <div className="space-y-1.5">
            <Label htmlFor={`correction-amount-${expenseId}`}>Corrected total amount (₹)</Label>
            <Input
              id={`correction-amount-${expenseId}`}
              name="amount"
              defaultValue={paiseToRupeeString(amountPaise)}
              inputMode="decimal"
              required
            />
            <p className="text-[11.5px] text-muted-foreground">Current approved amount {formatINR(amountPaise)}.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`correction-reason-${expenseId}`}>Why is the amount changing?</Label>
            <Textarea id={`correction-reason-${expenseId}`} name="reason" rows={3} required maxLength={500} placeholder="e.g. Vendor issued a revised invoice after removing two unused items." />
          </div>
        </ActionDialog>
      ) : null}

      {canEdit && openForReview ? (
        <Button asChild size="sm" variant="outline">
          <Link href={editHref ?? `/expenses/${expenseId}/edit`}>Edit claim</Link>
        </Button>
      ) : null}
    </div>
  );
}
