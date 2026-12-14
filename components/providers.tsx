"use client";

import { useEffect } from "react";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { useMathLabStore } from "@/lib/store";
import { useLearningStore } from "@/lib/learning-store";
import { UsageTracker } from "@/components/usage-tracker";

function RuntimeBridge() {
  const hydrate = useMathLabStore((state) => state.hydrate);
  const hydrateLearning = useLearningStore((state) => state.hydrate);
  useEffect(() => {
    hydrate();
    hydrateLearning();
    const restoreLearning = (event: PageTransitionEvent) => {
      if (event.persisted) useLearningStore.getState().restore();
    };
    window.addEventListener("pageshow", restoreLearning);
    return () => window.removeEventListener("pageshow", restoreLearning);
  }, [hydrate, hydrateLearning]);

  return <Toaster richColors position="top-center" />;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      {children}
      <UsageTracker />
      <RuntimeBridge />
    </ThemeProvider>
  );
}
