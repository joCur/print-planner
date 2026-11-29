import type { Project } from "@print-planner/contracts";
import type { CSSProperties } from "react";
import { cn } from "./lib/utils.ts";

// Projects without filaments get a neutral forest-grey cover, so the placeholder never looks like a colour choice.
const neutralColor = "#4f585e";

function isLight(hex: string): boolean {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 0xff;
  const green = (value >> 8) & 0xff;
  const blue = value & 0xff;
  // Perceived brightness (ITU-R BT.601 weights), on a 0-255 scale.
  return red * 0.299 + green * 0.587 + blue * 0.114 > 150;
}

// Layer lines in the project's first filament colour stand in for an image; CSS only, no thumbnail.
function PlaceholderCover({
  title,
  color,
  className,
}: {
  title: string;
  color: string | undefined;
  className?: string;
}) {
  const base = color ?? neutralColor;
  return (
    <span
      className={cn(
        "grid place-items-center bg-[repeating-linear-gradient(0deg,rgb(0_0_0/0.07)_0_2px,transparent_2px_5px),linear-gradient(150deg,color-mix(in_srgb,var(--cover),#fff_18%),color-mix(in_srgb,var(--cover),#000_22%))] font-bold font-display uppercase leading-none",
        isLight(base) ? "text-[#151515]" : "text-[#f3f2ed]",
        className,
      )}
      style={{ "--cover": base } as CSSProperties}
      data-cover=""
      aria-hidden="true"
    >
      {title.trim().charAt(0)}
    </span>
  );
}

// An imported project shows its stored cover, served by the API; every other project the
// placeholder in its first filament colour.
export function ProjectCover({ project, className }: { project: Project; className?: string }) {
  if (project.hasCover) {
    return (
      <img
        src={`/api/projects/${project.id}/cover`}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn("block w-full bg-surface-2 object-cover", className)}
        data-cover=""
        data-testid="project-cover-image"
      />
    );
  }
  return (
    <PlaceholderCover
      title={project.title}
      color={project.filaments[0]?.color}
      {...(className === undefined ? {} : { className })}
    />
  );
}
