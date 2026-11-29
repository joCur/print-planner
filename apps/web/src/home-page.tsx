import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiClient } from "./api-client.ts";

async function fetchHealth() {
  const response = await apiClient.api.health.$get();
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return response.json();
}

export function HomePage() {
  const { t } = useTranslation();
  const health = useQuery({ queryKey: ["health"], queryFn: fetchHealth });

  const state = health.isPending ? "pending" : health.isError ? "error" : health.data.status;

  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-semibold">{t("app.title")}</h1>
      <p className="mt-4" data-testid="api-status" data-state={state}>
        {t(`health.${state}`)}
      </p>
    </main>
  );
}
