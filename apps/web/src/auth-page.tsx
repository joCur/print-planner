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

// Bottom layer first; widths in px. The yellow layers use the accent so they follow the theme.
const towerLayers = [
  { width: 210, color: "#ece7da" },
  { width: 200, color: "#ece7da" },
  { width: 180, color: "#2f2f33" },
  { width: 150, color: "#2f2f33" },
  { width: 110, color: "var(--pp-accent)" },
  { width: 70, color: "var(--pp-accent)" },
];

export function delay(ms: number): CSSProperties {
  return { "--delay": ms } as CSSProperties;
}

export function Hero() {
  const { t } = useTranslation();
  return (
    <div
      className="relative hidden h-[480px] place-items-center overflow-hidden rounded-[28px] bg-card shadow-[inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[900px]:grid"
      style={delay(200)}
      aria-hidden="true"
    >
      <span className="absolute inset-0 bg-[radial-gradient(var(--pp-dot)_1.1px,transparent_1.4px)] bg-size-[18px_18px]" />
      <span className="tape absolute top-[46px] -right-[10%] -left-[10%] grid h-[34px] -rotate-8 place-items-center">
        <span className="rounded-[4px] bg-primary px-2.5 py-1 font-extrabold text-[13px] text-primary-foreground leading-none tracking-[0.2em]">
          {t("auth.heroTape")}
        </span>
      </span>
      <div className="relative grid h-[196px] content-end justify-items-center">
        <span className="absolute top-1 left-1/2 -ml-[150px] h-1.5 w-[300px] rounded-full bg-surface-3 shadow-[inset_0_0_0_1px_var(--pp-line-strong)]" />
        <span className="absolute top-0 left-1/2 -ml-[17px] h-10 w-[34px] motion-safe:animate-glide">
          <span className="absolute inset-x-0 top-0 bottom-3 rounded-sm bg-surface-3 shadow-[inset_0_0_0_1px_var(--pp-line-strong),0_6px_16px_rgb(0_0_0/0.25)]" />
          <span className="absolute inset-x-[11px] bottom-0.5 h-3 bg-ink-2 drop-shadow-[0_4px_6px_var(--pp-accent)] [clip-path:polygon(0_0,100%_0,70%_100%,30%_100%)]" />
        </span>
        {towerLayers.toReversed().map((layer, index) => (
          <span
            key={`${layer.width}-${layer.color}`}
            className="mt-[3px] block h-[18px] rounded-[6px] bg-linear-180 from-[color-mix(in_srgb,var(--layer),#fff_15%)] to-[color-mix(in_srgb,var(--layer),#000_15%)] motion-safe:animate-lay"
            style={
              {
                width: layer.width,
                "--layer": layer.color,
                "--delay": 500 + (towerLayers.length - 1 - index) * 110,
              } as CSSProperties
            }
          />
        ))}
        <span className="mt-1.5 block h-3.5 w-[260px] rounded-[7px] bg-surface-3 shadow-[inset_0_0_0_1px_var(--pp-line-strong)]" />
      </div>
      <span className="tape absolute -right-[10%] bottom-[52px] -left-[10%] h-[34px] rotate-5 opacity-90" />
    </div>
  );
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
      <div className="grid w-full max-w-[980px] items-center gap-7 min-[900px]:grid-cols-[400px_minmax(0,1fr)] min-[900px]:gap-14">
        <div className="grid w-full max-w-[400px] gap-[22px] justify-self-center">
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

        <Hero />
      </div>
    </main>
  );
}
