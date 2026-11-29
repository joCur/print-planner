import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { authClient, registrationQuery, sessionQuery } from "./auth-client.ts";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";

type Mode = "sign-in" | "sign-up";

const errorKeys: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "auth.errors.invalidCredentials",
  USER_ALREADY_EXISTS: "auth.errors.emailTaken",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "auth.errors.emailTaken",
  PASSWORD_TOO_SHORT: "auth.errors.passwordTooShort",
  PASSWORD_TOO_LONG: "auth.errors.passwordTooLong",
  INVALID_EMAIL: "auth.errors.invalidEmail",
};

// Better Auth's default limits; the server enforces them, the form only hints at them.
const minPasswordLength = 8;
const maxPasswordLength = 128;

const stackLayers = [
  { width: "30%", color: "#e8e2d0" },
  { width: "44%", color: "#e8e2d0" },
  { width: "58%", color: "#d9682b" },
  { width: "70%", color: "#d9682b" },
  { width: "80%", color: "#2f5d74" },
];

export function AuthPage({ mode }: { mode: Mode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { data: registration } = useSuspenseQuery(registrationQuery);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    setSubmitting(true);
    setErrorKey(null);
    const { error } =
      mode === "sign-in"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: "" });
    setSubmitting(false);

    if (error) {
      setErrorKey((error.code && errorKeys[error.code]) || "auth.errors.unknown");
      return;
    }
    queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
    await navigate({ to: "/queue" });
  }

  const isSignIn = mode === "sign-in";

  return (
    <main className="grid min-h-dvh items-center px-4 py-10">
      <div className="mx-auto grid w-full max-w-[1040px] items-center gap-10 min-[900px]:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="grid justify-items-start gap-7">
          <div className="grid gap-2.5">
            <span className="glyph size-[34px]" aria-hidden="true" />
            <h1 className="relative m-0 motion-safe:animate-rise pb-3.5 font-display font-extrabold text-display-xl uppercase tracking-[0.02em] min-[900px]:text-[4.75rem]">
              {t("app.title")}
              <span className="nozzle motion-safe:animate-sweep" aria-hidden="true" />
            </h1>
            <p className="m-0 max-w-[34ch] motion-safe:animate-rise text-muted-foreground">
              {t("auth.tagline")}
            </p>
          </div>

          <Card className="w-full max-w-[420px] motion-safe:animate-print-in p-6 motion-safe:[animation-delay:275ms]">
            <form
              className="grid gap-4"
              onSubmit={handleSubmit}
              aria-describedby={errorKey ? errorId : undefined}
              data-testid="auth-form"
            >
              <h2 className="m-0 font-bold font-display text-display-md uppercase tracking-[0.03em]">
                {t(isSignIn ? "auth.signIn.title" : "auth.signUp.title")}
              </h2>
              <div className="grid gap-1.5">
                <Label htmlFor={emailId}>{t("auth.email")}</Label>
                <Input
                  id={emailId}
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  aria-invalid={errorKey ? true : undefined}
                  data-testid="email-input"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={passwordId}>{t("auth.password")}</Label>
                <Input
                  id={passwordId}
                  name="password"
                  type="password"
                  autoComplete={isSignIn ? "current-password" : "new-password"}
                  required
                  minLength={isSignIn ? undefined : minPasswordLength}
                  maxLength={maxPasswordLength}
                  aria-invalid={errorKey ? true : undefined}
                  data-testid="password-input"
                />
                {isSignIn ? null : (
                  <span className="text-muted-foreground text-sm">
                    {t("auth.passwordHint", { count: minPasswordLength })}
                  </span>
                )}
                {errorKey ? (
                  <span
                    id={errorId}
                    role="alert"
                    className="text-destructive text-sm"
                    data-testid="auth-error"
                  >
                    {t(errorKey)}
                  </span>
                ) : null}
              </div>
              <Button type="submit" disabled={submitting} data-testid="auth-submit">
                {t(isSignIn ? "auth.signIn.submit" : "auth.signUp.submit")}
              </Button>
              {isSignIn && !registration.enabled ? null : (
                <p className="m-0 text-muted-foreground text-sm">
                  {t(isSignIn ? "auth.signIn.switchPrompt" : "auth.signUp.switchPrompt")}{" "}
                  <Link
                    to={isSignIn ? "/sign-up" : "/sign-in"}
                    className="font-semibold text-gold-strong underline-offset-4 hover:underline"
                    data-testid="auth-switch"
                  >
                    {t(isSignIn ? "auth.signIn.switchLink" : "auth.signUp.switchLink")}
                  </Link>
                </p>
              )}
            </form>
          </Card>
        </div>

        <div
          className="relative hidden h-[420px] content-end justify-items-center min-[900px]:grid"
          aria-hidden="true"
        >
          <span className="absolute top-4 right-0 font-bold text-label text-muted-foreground uppercase tracking-[0.08em]">
            {t("auth.layerReadout", { current: stackLayers.length, total: stackLayers.length })}
          </span>
          {stackLayers.toReversed().map((layer, index) => (
            <div
              key={`${layer.width}-${layer.color}`}
              className="layer h-[22px] motion-safe:animate-print-in rounded-sm motion-safe:[animation-duration:300ms]"
              style={{
                width: layer.width,
                ["--layer-color" as string]: layer.color,
                animationDelay: `${220 + (stackLayers.length - index) * 55}ms`,
              }}
            />
          ))}
          <div className="bg-pei mt-1 h-[18px] w-[92%] rounded-[3px] shadow-[0_4px_0_var(--pp-gold-press)]" />
        </div>
      </div>
    </main>
  );
}
