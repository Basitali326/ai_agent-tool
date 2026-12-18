"use client";
// React Query for the portal: lists are cached in the browser for 30 s, so going back to a page
// shows it at once and refreshes quietly, and the same list is never fetched twice at once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "./api";

export default function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            // Don't retry what will fail again (not found, not allowed, bad input, over a limit).
            retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status < 500),
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
