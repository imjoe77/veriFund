import { cn } from "@/lib/utils";

const tones = {
  default:
    "bg-primary text-white shadow-[0_1px_2px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.12)]",
  onDark: "bg-white/[0.08] text-white ring-1 ring-inset ring-white/15",
  light: "bg-white text-primary ring-1 ring-inset ring-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.06)]",
} as const;

export function BrandMark({
  className,
  tone = "default",
}: {
  className?: string;
  tone?: keyof typeof tones;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]",
        tones[tone],
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-[72%] w-[72%]">
        <path
          d="M4.75 6.5 9.75 15.5 14.75 6.5"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="m12.9 16.2 2.1 2.1 5-5.5"
          stroke={tone === "light" ? "#059669" : "#10b981"}
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
