import { cn } from "@/lib/utils";

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  const palettes = [
    "bg-navy-100 text-navy-700",
    "bg-emerald-100 text-emerald-800",
    "bg-amber-100 text-amber-800",
    "bg-sky-100 text-sky-800",
    "bg-rose-100 text-rose-800",
    "bg-slate-200 text-slate-700",
  ];
  const index = name.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0) % palettes.length;
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-1 ring-inset ring-black/[0.04]",
        palettes[index],
        className,
      )}
      aria-hidden
    >
      {initials}
    </span>
  );
}
