import { useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, Ellipsis, Folder, FolderPlus, Pencil, SearchX, Trash2 } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { useTranslation } from "react-i18next";
import { AddIdeasSheet, CollectionNameSheet, DeleteCollectionSheet } from "./collection-sheets.tsx";
import { collectionsQuery } from "./collections-client.ts";
import { Button } from "./components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu.tsx";
import { useIdeaSelection } from "./idea-selection.tsx";
import { IdeaViewBar, useShownIdeas } from "./idea-view.tsx";
import { FittingIdeas, useIdeaSheets } from "./ideas-page.tsx";
import { ideasQuery } from "./projects-client.ts";

const collectionRoute = getRouteApi("/app/ideas/collections/$collectionId");

const pageClass =
  "w-full max-w-[920px] px-4 pt-2 pb-[150px] lg:mx-auto lg:max-w-(--pp-page-width) lg:px-10 lg:pt-9 lg:pb-16";

// The header rises first, the list or empty state a moment later.
const contentDelay = { "--delay": 90 } as CSSProperties;

const emptyClass =
  "grid justify-items-center gap-2.5 rounded-xl border-[1.5px] border-line-strong border-dashed px-5 py-12 text-center motion-safe:animate-rise";

export function CollectionPage() {
  const { t } = useTranslation();
  const { collectionId } = collectionRoute.useParams();
  const { data: collections } = useSuspenseQuery(collectionsQuery);
  const { data: ideas } = useSuspenseQuery(ideasQuery);
  // Set when projects were just added to this collection.
  const savedProjectIds = useRouterState({
    select: (state) => state.location.state.savedProjectIds,
  });
  const { actions, sheets } = useIdeaSheets();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const collection = collections.find((candidate) => candidate.id === collectionId);
  const members = ideas.filter((idea) => idea.collection?.id === collectionId);
  const { shown } = useShownIdeas(members);
  const { selection, selectButton, bar } = useIdeaSelection(shown);
  if (collection === undefined) {
    return <CollectionNotFound />;
  }

  return (
    <>
      <main className={pageClass} data-testid="collection-page" data-collection-id={collection.id}>
        <Link
          to="/ideas"
          className="mb-3.5 -ml-1.5 inline-flex items-center gap-1.5 rounded-[10px] py-1.5 pr-2.5 pl-1.5 font-semibold text-[14px] text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-foreground motion-safe:animate-rise"
          aria-label={t("projectPage.back.ideas")}
          data-testid="collection-back"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("nav.ideas")}
        </Link>
        <div className="mb-[22px] flex flex-wrap items-end justify-between gap-x-4 gap-y-3 motion-safe:animate-rise">
          <div className="grid min-w-0 gap-1.5">
            <h1
              className="m-0 break-words font-bold font-display text-[34px] leading-[1.05] tracking-[-0.025em] lg:text-[42px]"
              data-testid="collection-title"
            >
              {collection.name}
            </h1>
            <p
              className="m-0 inline-flex items-center gap-1.5 text-[15px] text-ink-2"
              data-testid="collection-page-count"
              data-count={members.length}
            >
              <Folder className="size-4" aria-hidden="true" />
              {t("collections.count", { count: members.length })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="tint"
              onClick={() => setAdding(true)}
              data-testid="collection-add-ideas"
            >
              <FolderPlus aria-hidden="true" />
              {t("collections.add.open")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("collections.menu", { name: collection.name })}
                  data-testid="collection-menu"
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => setRenaming(true)}
                  data-testid="collection-rename"
                >
                  <Pencil aria-hidden="true" />
                  {t("collections.rename.open")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setDeleting(true)}
                  data-testid="collection-delete"
                >
                  <Trash2 aria-hidden="true" />
                  {t("collections.delete.open")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {members.length === 0 ? (
          <div className={emptyClass} style={contentDelay} data-testid="collection-empty">
            <span className="grid size-14 place-items-center rounded-[18px] bg-accent-soft text-accent-text">
              <Folder className="size-[26px] stroke-2" aria-hidden="true" />
            </span>
            <h2 className="m-0 mt-1 font-bold font-display text-xl leading-tight">
              {t("collections.empty.title")}
            </h2>
            <p className="m-0 max-w-[36ch] text-ink-2">{t("collections.empty.text")}</p>
          </div>
        ) : (
          <>
            <IdeaViewBar total={members.length} fitting={shown.length} select={selectButton} />
            <FittingIdeas
              ideas={shown}
              highlightedIds={savedProjectIds}
              actions={actions}
              selection={selection}
            />
          </>
        )}
      </main>
      {/* Outside the page's list, so a sheet slides out even after its idea left the collection. */}
      {sheets}
      {bar}
      <AddIdeasSheet collection={collection} open={adding} onClose={() => setAdding(false)} />
      <CollectionNameSheet
        open={renaming}
        collection={collection}
        onClose={() => setRenaming(false)}
      />
      <DeleteCollectionSheet
        collection={collection}
        ideaCount={members.length}
        open={deleting}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}

function CollectionNotFound() {
  const { t } = useTranslation();
  return (
    <main className={pageClass} data-testid="collection-not-found">
      <div className={emptyClass}>
        <span className="grid size-14 place-items-center rounded-[18px] bg-accent-soft text-accent-text">
          <SearchX className="size-[26px] stroke-2" aria-hidden="true" />
        </span>
        <h1 className="m-0 mt-1 font-bold font-display text-xl leading-tight">
          {t("collections.notFound.title")}
        </h1>
        <p className="m-0 max-w-[36ch] text-ink-2">{t("collections.notFound.text")}</p>
        <Button asChild className="mt-2">
          <Link to="/ideas">{t("projectPage.notFound.toIdeas")}</Link>
        </Button>
      </div>
    </main>
  );
}
