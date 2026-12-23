"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button, type ButtonProps } from "@/components/ui/button";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/actions/types";
import { cn } from "@/lib/utils";

type ActionFn = (formData: FormData) => Promise<ActionResult>;

export function SubmitButton({
  children,
  pendingLabel,
  className,
  ...props
}: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} className={className} {...props}>
      {pending ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          {pendingLabel ?? "Working…"}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

export function ActionForm({
  action,
  children,
  submitLabel = "Save",
  pendingLabel,
  className,
  hideSubmit = false,
  submitVariant = "default",
  fullWidthSubmit = false,
  submitClassName,
  footer,
  onSuccess,
  resetOnSuccess = false,
}: {
  action: ActionFn;
  children: ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
  className?: string;
  hideSubmit?: boolean;
  submitVariant?: ButtonProps["variant"];
  fullWidthSubmit?: boolean;
  submitClassName?: string;
  footer?: ReactNode;
  onSuccess?: () => void;
  resetOnSuccess?: boolean;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction] = useActionState<ActionResult | null, FormData>(
    async (_previous, formData) => action(formData),
    null,
  );

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      if (state.message) toast.success(state.message);
      onSuccess?.();
      if (resetOnSuccess) formRef.current?.reset();
      if (state.redirectTo) {
        router.push(state.redirectTo);
      } else {
        router.refresh();
      }
    } else {
      toast.error(state.message ?? "The action could not be completed.");
    }
    // Only react to a new server response object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className={cn("space-y-4", className)}>
      {state && !state.ok ? (
        <div className="rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
          <p className="font-medium">{state.message ?? "Please fix the highlighted fields."}</p>
          {state.fieldErrors && Object.keys(state.fieldErrors).length > 0 ? (
            <ul className="mt-1 list-inside list-disc space-y-0.5 text-red-700">
              {Object.entries(state.fieldErrors).map(([field, message]) => (
                <li key={field}>{message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {children}
      {footer ? (
        footer
      ) : hideSubmit ? null : (
        <div className={cn("flex pt-1", fullWidthSubmit ? "w-full" : "justify-end")}>
          <SubmitButton
            variant={submitVariant}
            size={fullWidthSubmit ? "lg" : "default"}
            pendingLabel={pendingLabel}
            className={cn(fullWidthSubmit && "w-full", submitClassName)}
          >
            {submitLabel}
          </SubmitButton>
        </div>
      )}
    </form>
  );
}
