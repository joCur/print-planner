import { Link } from "@tanstack/react-router";
import type { MouseEvent, ReactNode } from "react";
import { coverIn } from "./celebrate.ts";
import { cn } from "./lib/utils.ts";

// The cover of the opened card and the project page's large cover both take this class, which gives
// them one view transition name, so the transition grows the one into the other.
export const coverMorphClass = "pp-cover-morph";

// Only a plain click navigates in this tab; a click that opens a new tab leaves the cover unnamed,
// since a second named cover would cancel the next transition.
function nameCover(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const cover = coverIn(event.currentTarget.closest("[data-project-card]"));
  cover?.classList.add(coverMorphClass);
}

// A card's title, linked to the project's page. Its ::after covers the whole card (the closest
// positioned ancestor, marked data-project-card), so a click anywhere outside the card's buttons
// opens the project; the buttons sit above it with their own stacking.
export function ProjectLink({
  projectId,
  className,
  children,
}: {
  projectId: string;
  // Rounds the focus outline like the card it covers.
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      to="/projects/$projectId"
      params={{ projectId }}
      preload="intent"
      viewTransition
      onClick={nameCover}
      className={cn(
        "text-inherit no-underline outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-solid focus-visible:after:outline-ring focus-visible:after:-outline-offset-2",
        className,
      )}
      data-testid="project-link"
    >
      {children}
    </Link>
  );
}
