import type { Settings } from "@print-planner/contracts";
import { queryOptions } from "@tanstack/react-query";
import { apiClient } from "./api-client.ts";

export const settingsQuery = queryOptions({
  queryKey: ["settings"],
  queryFn: async () => {
    const response = await apiClient.api.settings.$get();
    if (!response.ok) {
      throw new Error(`Loading the settings failed with status ${response.status}`);
    }
    return response.json();
  },
});

export async function saveSettings(settings: Settings): Promise<Settings> {
  const response = await apiClient.api.settings.$put({ json: settings });
  if (response.status === 200) {
    return response.json();
  }
  throw new Error(`Saving the settings failed with status ${response.status}`);
}
