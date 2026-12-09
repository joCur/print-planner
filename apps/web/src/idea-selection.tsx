import type { Project } from "@print-planner/contracts";
import { FolderInput, ListChecks, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { MoveToCollectionSheet } from "./collection-sheets.tsx";
import { Button } from "./components/ui/button.tsx";
import { cn } from "./lib/utils.ts";

// What an idea card needs to take part in selecting.
export interface CardSelection {
  selecting: boolean;
  isSelected: (projectId: string) => boolean;
  toggle: (projectId: string) => void;
  // Starts selecting with this idea selected, as a long press does.
  startWith: (projectId: string) => void;
}

// Selecting several of a page's ideas to move them together. Only shown ideas can be selected: one
// that a shorter print time hides, or that moved away, drops out of the selection.
export function useIdeaSelection(shown: Project[]): {
  selection: CardSelection;
  selectButton: ReactNode;
  bar: ReactNode;
} {
  const [selecting, setSelecting] = useState(false);
  const [chosenIds, setChosenIds] = useState<ReadonlySet<string>>(new Set());
  const shownIds = new Set(shown.map((project) => project.id));
  if ([...chosenIds].some((id) => !shownIds.has(id))) {
    setChosenIds(new Set([...chosenIds].filter((id) => shownIds.has(id))));
  }
  const selected = shown.filter((project) => chosenIds.has(project.id));

  function end() {
    setSelecting(false);
    setChosenIds(new Set());
  }

  return {
    selection: {
      selecting,
      isSelected: (projectId) => chosenIds.has(projectId),
      toggle: (projectId) =>
        setChosenIds((current) => {
          const next = new Set(current);
          if (!next.delete(projectId)) {
            next.add(projectId);
          }
          return next;
        }),
      startWith: (projectId) => {
        setSelecting(true);
        setChosenIds(new Set([projectId]));
      },
    },
    selectButton:
      shown.length === 0 ? null : (
        <SelectButton selecting={selecting} onToggle={selecting ? end : () => setSelecting(true)} />
      ),
    bar: <SelectionBar selecting={selecting} selected={selected} onEnd={end} />,
  };
}

// Where the chips leave little room on phones, only the icon shows; the name stays for screen
// readers.
function SelectButton({ selecting, onToggle }: { selecting: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <Button
      variant="secondary"
      size="sm"
      className={cn(
        "h-8 w-8 rounded-full px-0 pointer-coarse:h-9 pointer-coarse:w-9 min-[45rem]:w-auto min-[45rem]:px-3 min-[45rem]:pointer-coarse:w-auto",
        selecting && "bg-accent-soft text-accent-text hover:bg-accent-soft",
      )}
      aria-pressed={selecting}
      title={t("selection.start")}
      onClick={onToggle}
      data-testid="idea-select"
    >
      <ListChecks aria-hidden="true" />
      <span className="sr-only min-[45rem]:not-sr-only">{t("selection.start")}</span>
    </Button>
  );
}

const barTransition = { duration: 0.24, ease: [0.2, 0.8, 0.2, 1] } as const;

// Floats where the tab bar floats on phones and covers it while ideas are selected; on desktop it
// stands centred below the content column, beside the sidebar.
function SelectionBar({
  selecting,
  selected,
  onEnd,
}: {
  selecting: boolean;
  selected: Project[];
  onEnd: () => void;
}) {
  const { t } = useTranslation();
  const [moving, setMoving] = useState<Project[]>();

  useEffect(() => {
    if (!selecting) {
      return;
    }
    // A sheet or menu that Escape closes marks the key as handled, so only a free Escape ends
    // selecting.
    function endOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onEnd();
      }
    }
    document.addEventListener("keydown", endOnEscape);
    return () => document.removeEventListener("keydown", endOnEscape);
  }, [selecting, onEnd]);

  return (
    <>
      <AnimatePresence>
        {selecting ? (
          <motion.section
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={barTransition}
            aria-label={t("selection.label")}
            className="fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-40 mx-auto flex min-h-[62px] max-w-[440px] items-center gap-2 rounded-[22px] bg-card p-[7px] shadow-[inset_0_0_0_1px_var(--pp-line-strong),var(--pp-shadow-pop)] lg:right-0 lg:bottom-6 lg:left-[260px]"
            data-testid="selection-bar"
          >
            <Button
              variant="ghost"
              size="icon"
              className="rounded-[15px]"
              onClick={onEnd}
              aria-label={t("selection.end")}
              title={t("selection.end")}
              data-testid="selection-end"
            >
              <X aria-hidden="true" />
            </Button>
            <p
              className="m-0 min-w-0 flex-1 font-[650] text-[14.5px] leading-tight"
              aria-live="polite"
              data-testid="selection-count"
              data-count={selected.length}
            >
              {t("selection.count", { count: selected.length })}
            </p>
            <Button
              className="rounded-[15px]"
              disabled={selected.length === 0}
              onClick={() => setMoving(selected)}
              data-testid="selection-move"
            >
              <FolderInput aria-hidden="true" />
              {t("selection.move")}
            </Button>
          </motion.section>
        ) : null}
      </AnimatePresence>
      <MoveToCollectionSheet
        projects={moving}
        onClose={() => setMoving(undefined)}
        onMoved={() => {
          setMoving(undefined);
          onEnd();
        }}
      />
    </>
  );
}

const longPressMs = 450;
// A finger drifts a little while held; more than this is a scroll, not a press.
const pressTolerancePx = 10;

// A touch held still on a card starts selecting. The press must not also act as a tap: the click
// that may follow it is swallowed, and so is the browser's own long-press menu for the card's link.
export function useLongPress(onLongPress: () => void, enabled: boolean) {
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const swallowClick = useRef(false);

  function cancel() {
    if (press.current !== null) {
      window.clearTimeout(press.current.timer);
      press.current = null;
    }
  }

  useEffect(
    () => () => {
      if (press.current !== null) {
        window.clearTimeout(press.current.timer);
      }
    },
    [],
  );

  return {
    onPointerDown: (event: PointerEvent) => {
      swallowClick.current = false;
      if (!enabled || event.pointerType !== "touch" || !event.isPrimary) {
        return;
      }
      cancel();
      press.current = {
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          press.current = null;
          swallowClick.current = true;
          onLongPress();
        }, longPressMs),
      };
    },
    onPointerMove: (event: PointerEvent) => {
      const start = press.current;
      if (
        start !== null &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > pressTolerancePx
      ) {
        cancel();
      }
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: MouseEvent) => {
      if (press.current !== null || swallowClick.current) {
        event.preventDefault();
      }
    },
    onClickCapture: (event: MouseEvent) => {
      if (swallowClick.current) {
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}
