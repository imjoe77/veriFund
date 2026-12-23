"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/**
 * Shows a toast for redirect-based flows (?created=..., ?updated=..., ?error=...)
 * and strips the flash parameter from the URL so a refresh does not repeat it.
 */
export function FlashToast({
  created,
  error,
  message,
}: {
  created?: string;
  error?: string;
  message?: string;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const createdKey = searchParams.get("created");
  const errorKey = searchParams.get("error");

  useEffect(() => {
    if (createdKey) {
      toast.success(created ?? message ?? "Saved successfully.");
    } else if (errorKey) {
      toast.error(error ?? decodeURIComponent(errorKey));
    }
    if (createdKey || errorKey) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("created");
      params.delete("error");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createdKey, errorKey]);

  return null;
}
