import { queryOptions } from "@tanstack/react-query";
import { createAuthClient } from "better-auth/client";
import { apiClient } from "./api-client.ts";

export const authClient = createAuthClient();

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async () => {
    const { data, error } = await authClient.getSession();
    if (error) {
      throw new Error(`Loading the session failed with status ${error.status}`);
    }
    return data;
  },
});

export const registrationQuery = queryOptions({
  queryKey: ["registration"],
  queryFn: async () => {
    const response = await apiClient.api.registration.$get();
    if (!response.ok) {
      throw new Error(`Loading the registration setting failed with status ${response.status}`);
    }
    return response.json();
  },
});

export const passwordResetQuery = queryOptions({
  queryKey: ["password-reset"],
  queryFn: async () => {
    const response = await apiClient.api["password-reset"].$get();
    if (!response.ok) {
      throw new Error(`Loading the password reset setting failed with status ${response.status}`);
    }
    return response.json();
  },
});
