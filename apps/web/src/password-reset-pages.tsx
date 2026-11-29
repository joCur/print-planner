import { resetLinkLifetimeMinutes } from "@print-planner/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, type LucideIcon, MailCheck } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { authClient, sessionQuery } from "./auth-client.ts";
import { delay, Hero, maxPasswordLength, minPasswordLength } from "./auth-page.tsx";
import { Wordmark } from "./brand.tsx";
import { Button } from "./components/ui/button.tsx";
import { Card } from "./components/ui/card.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";

function PasswordResetLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-8">
      <div className="grid w-full max-w-[980px] items-center gap-7 min-[900px]:grid-cols-[400px_minmax(0,1fr)] min-[900px]:gap-14">
        <div className="grid w-full max-w-[400px] gap-[22px] justify-self-center">
          <span className="motion-safe:animate-rise">
            <Wordmark />
          </span>
          <div className="motion-safe:animate-rise" style={delay(60)}>
            <h1 className="m-0 font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em]">
              {title}
            </h1>
            <p className="m-0 mt-2 text-ink-2">{subtitle}</p>
          </div>
          <Card className="p-[22px] motion-safe:animate-rise" style={delay(120)}>
            {children}
          </Card>
          <p
            className="m-0 text-center text-[14px] text-ink-2 motion-safe:animate-rise"
            style={delay(180)}
          >
            <Link
              to="/sign-in"
              className="rounded-[4px] font-[650] text-accent-text underline-offset-4 hover:underline"
              data-testid="back-to-sign-in"
            >
              {t("auth.backToSignIn")}
            </Link>
          </p>
        </div>
        <Hero />
      </div>
    </main>
  );
}

function Notice({
  icon: Icon,
  title,
  text,
  testId,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  testId: string;
}) {
  return (
    <div className="flex items-start gap-3" role="status" data-testid={testId}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground motion-safe:animate-rise">
        <Icon aria-hidden="true" className="size-[18px]" />
      </span>
      <div className="grid gap-1">
        <strong className="font-[650]">{title}</strong>
        <span className="text-[14px] text-ink-2">{text}</span>
      </div>
    </div>
  );
}

function ErrorText({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span
      id={id}
      role="alert"
      className="font-semibold text-[13px] text-destructive"
      data-testid="auth-error"
    >
      {children}
    </span>
  );
}

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const emailId = useId();
  const errorId = useId();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email"));
    setSubmitting(true);
    setFailed(false);
    const { error } = await authClient.requestPasswordReset({ email });
    setSubmitting(false);
    if (error) {
      setFailed(true);
      return;
    }
    setSentTo(email);
  }

  return (
    <PasswordResetLayout title={t("auth.forgot.title")} subtitle={t("auth.forgot.subtitle")}>
      {sentTo === null ? (
        <form
          className="grid gap-3.5"
          onSubmit={handleSubmit}
          aria-describedby={failed ? errorId : undefined}
          data-testid="forgot-password-form"
        >
          <div className="grid gap-1.5">
            <Label htmlFor={emailId}>{t("auth.email")}</Label>
            <Input
              id={emailId}
              name="email"
              type="email"
              autoComplete="email"
              required
              data-testid="email-input"
            />
            {failed ? <ErrorText id={errorId}>{t("auth.forgot.failed")}</ErrorText> : null}
          </div>
          <Button
            type="submit"
            size="lg"
            className="mt-1"
            disabled={submitting}
            data-testid="auth-submit"
          >
            {t("auth.forgot.submit")}
            <ArrowRight aria-hidden="true" />
          </Button>
        </form>
      ) : (
        <Notice
          icon={MailCheck}
          title={t("auth.forgot.sentTitle")}
          text={t("auth.forgot.sentText", { email: sentTo, minutes: resetLinkLifetimeMinutes })}
          testId="reset-link-sent"
        />
      )}
    </PasswordResetLayout>
  );
}

export function ResetPasswordPage({ token }: { token: string | undefined }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const passwordId = useId();
  const errorId = useId();
  const [state, setState] = useState<"form" | "done" | "invalid">(
    token === undefined ? "invalid" : "form",
  );
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (token === undefined) {
      return;
    }
    const newPassword = String(new FormData(event.currentTarget).get("password"));
    setSubmitting(true);
    setErrorKey(null);
    const { error } = await authClient.resetPassword({ token, newPassword });
    setSubmitting(false);
    if (error) {
      if (error.code === "INVALID_TOKEN") {
        setState("invalid");
      } else {
        setErrorKey(
          error.code === "PASSWORD_TOO_SHORT"
            ? "auth.errors.passwordTooShort"
            : error.code === "PASSWORD_TOO_LONG"
              ? "auth.errors.passwordTooLong"
              : "auth.errors.unknown",
        );
      }
      return;
    }
    // Resetting signs out every session, this browser's included.
    queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
    setState("done");
  }

  return (
    <PasswordResetLayout title={t("auth.reset.title")} subtitle={t("auth.reset.subtitle")}>
      {state === "form" ? (
        <form
          className="grid gap-3.5"
          onSubmit={handleSubmit}
          aria-describedby={errorKey ? errorId : undefined}
          data-testid="reset-password-form"
        >
          <div className="grid gap-1.5">
            <Label htmlFor={passwordId}>{t("auth.reset.newPassword")}</Label>
            <Input
              id={passwordId}
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={minPasswordLength}
              maxLength={maxPasswordLength}
              aria-invalid={errorKey ? true : undefined}
              data-testid="password-input"
            />
            <span className="text-[13px] text-ink-3">
              {t("auth.passwordHint", { count: minPasswordLength })}
            </span>
            {errorKey ? <ErrorText id={errorId}>{t(errorKey)}</ErrorText> : null}
          </div>
          <Button
            type="submit"
            size="lg"
            className="mt-1"
            disabled={submitting}
            data-testid="auth-submit"
          >
            {t("auth.reset.submit")}
            <ArrowRight aria-hidden="true" />
          </Button>
        </form>
      ) : state === "done" ? (
        <div className="grid gap-4">
          <Notice
            icon={Check}
            title={t("auth.reset.doneTitle")}
            text={t("auth.reset.doneText")}
            testId="password-changed"
          />
          <Button asChild size="lg">
            <Link to="/sign-in" data-testid="continue-to-sign-in">
              {t("auth.signIn.submit")}
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4">
          <ErrorText id={errorId}>{t("auth.reset.invalidLink")}</ErrorText>
          <Button asChild variant="tint" size="lg">
            <Link to="/forgot-password" data-testid="request-new-link">
              {t("auth.reset.requestNew")}
            </Link>
          </Button>
        </div>
      )}
    </PasswordResetLayout>
  );
}
