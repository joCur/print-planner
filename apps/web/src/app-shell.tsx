import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link, Outlet, useNavigate } from "@tanstack/react-router";
import { CheckCheck, Lightbulb, ListOrdered, LogOut, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { authClient } from "./auth-client.ts";
import { Button } from "./components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "./components/ui/sheet.tsx";

const appRoute = getRouteApi("/app");

const areas: { to: "/ideas" | "/queue" | "/printed"; labelKey: string; icon: LucideIcon }[] = [
  { to: "/ideas", labelKey: "nav.ideas", icon: Lightbulb },
  { to: "/queue", labelKey: "nav.queue", icon: ListOrdered },
  { to: "/printed", labelKey: "nav.printed", icon: CheckCheck },
];

function useSignOut() {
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

function Wordmark() {
  const { t } = useTranslation();
  return (
    <Link
      to="/queue"
      className="inline-flex items-center gap-2.5 font-display font-extrabold text-[1.375rem] uppercase leading-none tracking-[0.06em]"
    >
      <span className="glyph size-[22px]" aria-hidden="true" />
      {t("app.title")}
    </Link>
  );
}

function SignOutButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  return (
    <>
      <Button
        variant="ghost"
        className={className}
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
        data-testid="sign-out"
      >
        <LogOut aria-hidden="true" />
        {t("account.signOut")}
      </Button>
      {signOut.isError ? (
        <span role="alert" className="text-destructive text-sm">
          {t("account.signOutFailed")}
        </span>
      ) : null}
    </>
  );
}

export function AppShell() {
  const { t } = useTranslation();
  const { session } = appRoute.useRouteContext();
  const email = session.user.email;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[248px_minmax(0,1fr)]" data-testid="app-shell">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r bg-surface/85 px-5 py-6 lg:flex">
        <Wordmark />
        <nav aria-label={t("nav.label")} className="grid gap-0.5">
          {areas.map((area) => (
            <Link
              key={area.to}
              to={area.to}
              className="rounded-r-md border-l-[3px] border-transparent px-3 py-2 font-bold font-display text-display-md text-muted-foreground uppercase tracking-[0.03em] hover:text-foreground aria-[current=page]:border-gold aria-[current=page]:bg-surface-raised aria-[current=page]:text-foreground"
            >
              {t(area.labelKey)}
            </Link>
          ))}
        </nav>
        <div className="mt-auto grid gap-1 border-t pt-4">
          <SignOutButton className="justify-start px-1 text-muted-foreground hover:text-foreground" />
          <span className="truncate px-1 font-mono text-[0.6875rem] text-muted-foreground">
            {email}
          </span>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex items-center justify-between gap-3 border-b bg-surface/80 px-4 py-2.5 lg:hidden">
          <Wordmark />
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" aria-label={t("account.menu")}>
                <span className="font-display font-extrabold text-lg uppercase" aria-hidden="true">
                  {email.charAt(0)}
                </span>
              </Button>
            </SheetTrigger>
            <SheetContent>
              <SheetTitle>{t("account.menu")}</SheetTitle>
              <SheetDescription>{email}</SheetDescription>
              <SignOutButton className="justify-start" />
            </SheetContent>
          </Sheet>
        </header>

        <Outlet />

        <nav
          aria-label={t("nav.label")}
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          {areas.map((area) => (
            <Link
              key={area.to}
              to={area.to}
              className="group -mt-px flex flex-col items-center gap-0.5 border-t-[3px] border-transparent px-1 pt-2 pb-2.5 font-bold text-[0.6875rem] text-muted-foreground uppercase tracking-[0.07em] aria-[current=page]:border-gold aria-[current=page]:text-foreground"
            >
              <area.icon
                className="size-5 stroke-[1.75] group-aria-[current=page]:text-gold-strong"
                aria-hidden="true"
              />
              {t(area.labelKey)}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
