import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { RouterProvider } from "react-router-dom";
import { api } from "../lib/api";
import { refreshAccessToken } from "../lib/api";
import { useAuthStore } from "../lib/auth-store";
import type { PublicConfig } from "../lib/types";
import { BRAND } from "../branding";
import { router } from "./router";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 5_000, refetchOnWindowFocus: true },
  },
});

function AuthBootstrap({ children }: { children: ReactNode }) {
  const setReady = useAuthStore((state) => state.setReady);
  useEffect(() => {
    let active = true;
    refreshAccessToken().finally(() => {
      if (active && !useAuthStore.getState().user) setReady(true);
    });
    return () => {
      active = false;
    };
  }, [setReady]);
  return children;
}

export function AppProviders() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthBootstrap>
        <DocumentTitle />
        <RouterProvider router={router} />
      </AuthBootstrap>
    </QueryClientProvider>
  );
}

function DocumentTitle() {
  const config = useQuery({
    queryKey: ["public-config"],
    queryFn: () => api<{ data: PublicConfig }>("/api/v1/public/config"),
  });
  useEffect(() => {
    document.title = config.data?.data.appName || BRAND.name;
  }, [config.data]);
  return null;
}

export { queryClient };
