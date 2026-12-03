import type { Collection, Project } from "@print-planner/contracts";
import { Link } from "@tanstack/react-router";
import { Folder } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "./lib/utils.ts";
import { ProjectCover } from "./project-cover.tsx";

const previewSize = 4;

// How the newest covers share the preview: one fills it, two stand side by side, the first of
// three takes the left half, and four sit two by two.
const layouts = {
  1: { grid: "grid-cols-1 grid-rows-1", first: "" },
  2: { grid: "grid-cols-2 grid-rows-1", first: "" },
  3: { grid: "grid-cols-2 grid-rows-2", first: "row-span-2" },
  4: { grid: "grid-cols-2 grid-rows-2", first: "" },
} as const;

function isPreviewCount(count: number): count is keyof typeof layouts {
  return count in layouts;
}

// The covers of the collection's newest ideas; an empty collection shows a folder.
function Preview({ ideas }: { ideas: Project[] }) {
  const tiles = ideas.slice(0, previewSize);
  const count = tiles.length;
  if (!isPreviewCount(count)) {
    return (
      <div
        className="grid aspect-square place-items-center bg-surface-2 text-ink-3 min-[560px]:aspect-[4/3]"
        data-testid="collection-preview"
      >
        <Folder className="size-7 stroke-[1.6]" aria-hidden="true" />
      </div>
    );
  }
  const layout = layouts[count];
  return (
    <div
      className={cn("grid aspect-square gap-0.5 min-[560px]:aspect-[4/3]", layout.grid)}
      data-testid="collection-preview"
    >
      {tiles.map((idea, index) => (
        <span
          key={idea.id}
          className={cn("min-h-0", index === 0 && layout.first)}
          data-testid="collection-preview-tile"
          data-project-id={idea.id}
        >
          <ProjectCover project={idea} className="size-full" />
        </span>
      ))}
    </div>
  );
}

export function CollectionCard({
  collection,
  ideas,
  style,
}: {
  collection: Collection;
  // The collection's ideas, newest first.
  ideas: Project[];
  style: CSSProperties;
}) {
  const { t } = useTranslation();
  return (
    <li className="grid" data-testid="collection-card" data-collection-id={collection.id}>
      <div
        className="relative grid grid-cols-[96px_minmax(0,1fr)] overflow-hidden rounded-xl bg-card shadow-[var(--pp-shadow),inset_0_0_0_1px_var(--pp-line)] motion-safe:animate-rise min-[560px]:grid-cols-1 min-[560px]:grid-rows-[auto_1fr]"
        style={style}
      >
        <Preview ideas={ideas} />
        <div className="flex flex-col justify-center gap-1 p-3.5 min-[560px]:justify-start min-[560px]:p-4">
          <h3 className="m-0 line-clamp-2 font-[650] text-[15.5px] leading-snug">
            <Link
              to="/ideas/collections/$collectionId"
              params={{ collectionId: collection.id }}
              preload="intent"
              className="text-inherit no-underline outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-solid focus-visible:after:outline-ring focus-visible:after:-outline-offset-2"
              data-testid="collection-link"
            >
              {collection.name}
            </Link>
          </h3>
          <span
            className="inline-flex items-center gap-1.5 text-[13px] text-ink-2"
            data-testid="collection-count"
            data-count={ideas.length}
          >
            <Folder className="size-3.5" aria-hidden="true" />
            {t("collections.count", { count: ideas.length })}
          </span>
        </div>
      </div>
    </li>
  );
}
