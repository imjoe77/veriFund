import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="top-right"
      theme="light"
      richColors
      closeButton
      toastOptions={{
        className: "font-sans !rounded-xl",
        duration: 5000,
      }}
    />
  );
}
