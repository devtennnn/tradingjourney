"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const init = useSession((s) => s.init);
  useEffect(() => init(), [init]);
  const initLang = useLang((s) => s.init);
  useEffect(() => initLang(), [initLang]);
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
