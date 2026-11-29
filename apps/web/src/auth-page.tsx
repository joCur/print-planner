import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { type CSSProperties, type FormEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { authClient, passwordResetQuery, registrationQuery, sessionQuery } from "./auth-client.ts";
import { Wordmark } from "./brand.tsx";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { shake } from "./shake.ts";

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
export const minPasswordLength = 8;
export const maxPasswordLength = 128;

export function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

export function AuthPage({ mode, importUrl }: { mode: Mode; importUrl: string | undefined }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const emailId = useId();
  const passwordId = useId();
  const errorId = useId();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const { data: registration } = useSuspenseQuery(registrationQuery);
  const { data: passwordReset } = useSuspenseQuery(passwordResetQuery);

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
      setFailedAttempts((count) => count + 1);
      return;
    }
    queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
    if (importUrl === undefined) {
      await navigate({ to: "/queue" });
    } else {
      await navigate({ to: "/import", search: { url: importUrl } });
    }
  }

  useEffect(() => {
    const field = passwordRef.current;
    if (failedAttempts === 0 || !field) {
      return;
    }
    shake(field);
  }, [failedAttempts]);

  const isSignIn = mode === "sign-in";

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <div className="grid w-full max-w-[400px] gap-[22px]">
        <span className="motion-safe:animate-rise">
          <Wordmark />
        </span>
        <div className="motion-safe:animate-rise" style={delay(60)}>
          <h1 className="m-0 font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em]">
            {t(isSignIn ? "auth.signIn.title" : "auth.signUp.title")}
          </h1>
          <p className="m-0 mt-2 text-ink-2">
            {t(isSignIn ? "auth.signIn.subtitle" : "auth.signUp.subtitle")}
          </p>
        </div>

        <Card className="p-[22px] motion-safe:animate-rise" style={delay(120)}>
          <form
            className="grid gap-3.5"
            onSubmit={handleSubmit}
            aria-describedby={errorKey ? errorId : undefined}
            data-testid="auth-form"
          >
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
              <div className="flex items-baseline justify-between gap-3">
                <Label htmlFor={passwordId}>{t("auth.password")}</Label>
                {isSignIn && passwordReset.enabled ? (
                  <Link
                    to="/forgot-password"
                    className="rounded-[4px] font-[650] text-[13px] text-accent-text underline-offset-4 hover:underline"
                    data-testid="forgot-password"
                  >
                    {t("auth.forgotLink")}
                  </Link>
                ) : null}
              </div>
              <Input
                ref={passwordRef}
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
                <span className="text-[13px] text-ink-3">
                  {t("auth.passwordHint", { count: minPasswordLength })}
                </span>
              )}
              {errorKey ? (
                <span
                  id={errorId}
                  role="alert"
                  className="font-semibold text-[13px] text-destructive"
                  data-testid="auth-error"
                >
                  {t(errorKey)}
                </span>
              ) : null}
            </div>
            <Button
              type="submit"
              size="lg"
              className="mt-1"
              disabled={submitting}
              data-testid="auth-submit"
            >
              {t(isSignIn ? "auth.signIn.submit" : "auth.signUp.submit")}
              <ArrowRight aria-hidden="true" />
            </Button>
          </form>
        </Card>

        {isSignIn && !registration.enabled ? null : (
          <p
            className="m-0 text-center text-[14px] text-ink-2 motion-safe:animate-rise"
            style={delay(180)}
          >
            {t(isSignIn ? "auth.signIn.switchPrompt" : "auth.signUp.switchPrompt")}{" "}
            <Link
              to={isSignIn ? "/sign-up" : "/sign-in"}
              search={importUrl === undefined ? {} : { importUrl }}
              className="rounded-[4px] font-[650] text-accent-text underline-offset-4 hover:underline"
              data-testid="auth-switch"
            >
              {t(isSignIn ? "auth.signIn.switchLink" : "auth.signUp.switchLink")}
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
