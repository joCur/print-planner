import type { Project } from "@print-planner/contracts";
import { type CSSProperties, useId } from "react";
import { cn } from "./lib/utils.ts";
import { layerColor } from "./print-loop.tsx";

// Projects without filaments get neutral layers, so the placeholder never looks like a colour choice.
const neutralColor = "var(--pp-ink-3)";

// The piece stands centred in a 4:3 box; the SVG scales it to fit any cover, from a 42 px row to
// the large cover, without stretching it.
const box = { width: 120, height: 90 };
const piece = { bottom: 71, height: 52, widest: 96, narrowest: 40 };
const seam = 0.6;

function layersOf(colors: string[]) {
  // One layer per filament, but never so few that it stops reading as a print, nor so many that
  // the layers blur together in a small row.
  const count = Math.min(8, Math.max(5, colors.length));
  const height = piece.height / count;
  return Array.from({ length: count }, (_, layer) => {
    const width = piece.widest - ((piece.widest - piece.narrowest) * layer) / (count - 1);
    return {
      layer,
      x: (box.width - width) / 2,
      y: piece.bottom - (layer + 1) * height + seam / 2,
      width,
      height: height - seam,
      color: layerColor(colors, layer, count),
    };
  });
}

// The finished piece of the print loop, in the project's filament colours from the bottom up, on a
// plate tinted with its first filament. Drawn from stored data; nothing is generated or stored.
export function PlaceholderCover({
  filamentColors,
  className,
}: {
  filamentColors: string[];
  className?: string;
}) {
  const linesId = useId();
  const colors = filamentColors.length > 0 ? filamentColors : [neutralColor];
  const layers = layersOf(colors);
  return (
    <span
      className={cn(
        "relative block overflow-hidden bg-[radial-gradient(var(--pp-dot)_1px,transparent_1.3px),radial-gradient(closest-side,var(--pp-cover-glow),transparent),linear-gradient(color-mix(in_srgb,var(--cover)_14%,var(--pp-cover-plate)),color-mix(in_srgb,var(--cover)_14%,var(--pp-cover-plate)))] bg-[length:9px_9px,100%_100%,100%_100%]",
        className,
      )}
      style={{ "--cover": colors[0] } as CSSProperties}
      data-cover=""
      data-testid="project-cover-placeholder"
      aria-hidden="true"
    >
      <svg
        viewBox={`0 0 ${box.width} ${box.height}`}
        className="absolute inset-0 size-full"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <pattern id={linesId} width={4} height={2.2} patternUnits="userSpaceOnUse">
            <rect className="pp-cover-lines" width={4} height={0.6} />
          </pattern>
        </defs>
        <ellipse
          className="pp-cover-shadow"
          cx={box.width / 2}
          cy={piece.bottom + 1.2}
          rx={piece.widest / 2 + 6}
          ry={3.4}
        />
        {layers.map(({ layer, x, y, width, height, color }) => (
          <g key={layer}>
            <rect
              className="pp-cover-layer"
              data-testid="cover-layer"
              x={x}
              y={y}
              width={width}
              height={height}
              rx={Math.min(1.4, height / 4)}
              style={{ fill: color }}
            />
            <rect
              x={x}
              y={y}
              width={width}
              height={height}
              rx={Math.min(1.4, height / 4)}
              fill={`url(#${linesId})`}
            />
            <rect
              className="pp-cover-highlight"
              x={x + 1.2}
              y={y + 0.5}
              width={width - 2.4}
              height={Math.max(0.9, height * 0.12)}
              rx={0.6}
            />
          </g>
        ))}
      </svg>
    </span>
  );
}

// The address of a project's stored cover; it names the image, so a replaced image is fetched anew.
export function coverSrc(projectId: string, coverId: string): string {
  return `/api/projects/${projectId}/cover?v=${coverId}`;
}

// A project with a stored image shows it, served by the API; every other project the placeholder
// in its filament colours.
export function ProjectCover({ project, className }: { project: Project; className?: string }) {
  if (project.coverId !== null) {
    return (
      <img
        src={coverSrc(project.id, project.coverId)}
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
      filamentColors={project.filaments.map((filament) => filament.color)}
      {...(className === undefined ? {} : { className })}
    />
  );
}
