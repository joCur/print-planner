import { useQueryClient } from "@tanstack/react-query";
import { Check, Info, TriangleAlert } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Toaster, toast } from "sonner";
import { projectsKey } from "./projects-client.ts";

const undoWindowMs = 4200;
// A notice explains something, so it stays long enough to be read.
const noticeMs = 8000;

// The tab bar holds the bottom of the screen below the large layout, so toasts sit above it there.
const largeLayout = "(min-width: 1024px)";

function subscribeToLayout(onChange: () => void) {
  const query = window.matchMedia(largeLayout);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// Sonner brings its own font stack; toasts use the app's.
const toasterStyle = { "--width": "420px", fontFamily: "inherit" } as CSSProperties;

export function Toasts() {
  const large = useSyncExternalStore(
    subscribeToLayout,
    () => window.matchMedia(largeLayout).matches,
  );
  return (
    <Toaster
      position={large ? "bottom-right" : "bottom-center"}
      offset={large ? 24 : { bottom: "calc(96px + env(safe-area-inset-bottom, 0px))" }}
      mobileOffset={{ bottom: "calc(96px + env(safe-area-inset-bottom, 0px))" }}
      gap={8}
      style={toasterStyle}
    />
  );
}

function ToastCard({
  icon,
  message,
  children,
  testId,
}: {
  icon: ReactNode;
  message: string;
  children?: ReactNode;
  testId: string;
}) {
  return (
    <div
      className="relative flex w-full items-center gap-3 overflow-hidden rounded-[16px] bg-toast py-2.5 pr-2.5 pl-3.5 font-semibold text-[14px] text-toast-ink shadow-[var(--pp-shadow-pop)] motion-safe:animate-toast-in"
      data-testid={testId}
    >
      {icon}
      <span className="min-w-0 flex-1">{message}</span>
      {children}
    </div>
  );
}

const drain = { animationDuration: `${undoWindowMs}ms` } satisfies CSSProperties;

// Confirms a change the server has saved and offers to take it back for a few seconds. Taking it
// back runs the given undo; whether it worked or not, the views then show the server's state.
export function useUndoToast() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const showFailure = () =>
    toast.custom(
      () => (
        <ToastCard
          icon={<TriangleAlert className="size-5 flex-none text-destructive" aria-hidden="true" />}
          message={t("toast.undoFailed")}
          testId="toast-undo-failed"
        />
      ),
      { duration: undoWindowMs },
    );

  const runUndo = async (undo: () => Promise<unknown>) => {
    try {
      await undo();
    } catch (error) {
      showFailure();
      reportError(error);
    } finally {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    }
  };

  return (message: string, undo: () => Promise<unknown>) =>
    toast.custom(
      (id) => (
        <ToastCard
          icon={
            <span className="grid size-[26px] flex-none place-items-center rounded-full bg-primary text-primary-foreground motion-safe:animate-pop">
              <Check className="size-3.5 stroke-3" aria-hidden="true" />
            </span>
          }
          message={message}
          testId="toast"
        >
          <button
            type="button"
            className="h-8 flex-none cursor-pointer rounded-[10px] bg-white/10 px-3 font-bold text-[13.5px] text-primary transition-colors hover:bg-white/15 pointer-coarse:h-10"
            onClick={() => {
              toast.dismiss(id);
              void runUndo(undo);
            }}
            data-testid="toast-undo"
          >
            {t("toast.undo")}
          </button>
          <span
            className="absolute inset-x-3.5 bottom-0 h-0.5 origin-left rounded-[2px] bg-primary opacity-55 motion-safe:animate-drain motion-reduce:hidden"
            style={drain}
            aria-hidden="true"
          />
        </ToastCard>
      ),
      { duration: undoWindowMs },
    );
}

// Tells the user something about a change the server has saved that needs no undo.
export function useNoticeToast() {
  return (message: string) =>
    toast.custom(
      () => (
        <ToastCard
          icon={<Info className="size-5 flex-none text-primary" aria-hidden="true" />}
          message={message}
          testId="toast-notice"
        />
      ),
      { duration: noticeMs },
    );
}
