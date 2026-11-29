import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { authClient } from "./auth-client.ts";

export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await authClient.signOut();
      if (error) {
        throw new Error(`Signing out failed with status ${error.status}`);
      }
    },
    onSuccess: async () => {
      // Drop everything cached for this account so the next one starts clean.
      queryClient.clear();
      await navigate({ to: "/sign-in" });
    },
  });
}

export function SignOutFailed() {
  const { t } = useTranslation();
  return (
    <span role="alert" className="font-semibold text-[13px] text-destructive">
      {t("account.signOutFailed")}
    </span>
  );
}
