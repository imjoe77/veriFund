import { BadgeCheck, Banknote, XCircle } from "lucide-react";

import { ActionDialog } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { settlementAction } from "@/lib/actions/settlements";
import { formatINR } from "@/lib/money";

export function SettlementActions({
  settlementId,
  reference,
  status,
  amountPaise,
  canReview,
}: {
  settlementId: string;
  reference: string;
  status: string;
  amountPaise: number;
  canReview: boolean;
}) {
  if (!canReview) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {status === "PENDING" ? (
        <ActionDialog
          trigger={
            <Button size="sm" variant="outline">
              <BadgeCheck className="h-3.5 w-3.5" /> Approve
            </Button>
          }
          title={`Approve reimbursement ${reference}?`}
          description={`Marks ${formatINR(amountPaise)} as approved for payout. Payment is recorded separately.`}
          action={settlementAction}
          submitLabel="Approve"
        >
          <input type="hidden" name="settlementId" value={settlementId} />
          <input type="hidden" name="action" value="APPROVE" />
          <div className="space-y-1.5">
            <Label htmlFor={`settle-approve-${settlementId}`}>Note (optional)</Label>
            <Textarea id={`settle-approve-${settlementId}`} name="notes" rows={2} maxLength={500} />
          </div>
        </ActionDialog>
      ) : null}

      {status === "APPROVED" ? (
        <ActionDialog
          trigger={
            <Button size="sm" variant="emerald">
              <Banknote className="h-3.5 w-3.5" /> Mark paid
            </Button>
          }
          title={`Mark ${reference} as paid?`}
          description={`Records ${formatINR(amountPaise)} as reimbursed. An informational settlement entry is appended to the ledger; the expense was already recognised on approval.`}
          action={settlementAction}
          submitLabel="Confirm payment"
          submitVariant="emerald"
        >
          <input type="hidden" name="settlementId" value={settlementId} />
          <input type="hidden" name="action" value="PAY" />
          <div className="space-y-1.5">
            <Label htmlFor={`settle-pay-${settlementId}`}>Payment reference / note</Label>
            <Textarea id={`settle-pay-${settlementId}`} name="notes" rows={2} maxLength={500} placeholder="e.g. UPI transfer ref 402913..." />
          </div>
        </ActionDialog>
      ) : null}

      {status === "PENDING" || status === "APPROVED" ? (
        <ActionDialog
          trigger={
            <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50 hover:text-red-800">
              <XCircle className="h-3.5 w-3.5" />
            </Button>
          }
          title={`Reject reimbursement ${reference}?`}
          description="The settled amount will no longer be payable."
          action={settlementAction}
          submitLabel="Reject"
          submitVariant="destructive"
        >
          <input type="hidden" name="settlementId" value={settlementId} />
          <input type="hidden" name="action" value="REJECT" />
          <div className="space-y-1.5">
            <Label htmlFor={`settle-reject-${settlementId}`}>Reason</Label>
            <Textarea id={`settle-reject-${settlementId}`} name="notes" rows={2} required maxLength={500} />
          </div>
        </ActionDialog>
      ) : null}
    </div>
  );
}
