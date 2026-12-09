import { type Collection, collectionNameMaxLength, type Project } from "@print-planner/contracts";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Folder, FolderOutput, FolderPlus, Pencil, Trash2 } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  byName,
  collectionsQuery,
  createCollection,
  deleteCollection,
  moveIntoCollection,
  type Naming,
  renameCollection,
  takeOutOfCollection,
} from "./collections-client.ts";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Label } from "./components/ui/label.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./components/ui/sheet.tsx";
import { cn } from "./lib/utils.ts";
import { ProjectCover } from "./project-cover.tsx";
import { ideasQuery, projectsKey } from "./projects-client.ts";
import { shake } from "./shake.ts";
import { useUndoToast } from "./toasts.tsx";

const failureClass = "font-semibold text-[13px] text-destructive";

// A sheet of choices takes the focus itself on opening, not its first choice, whose focus ring
// would read as a choice already made. The sheet itself shows no ring; its title says it is open.
function focusSheet(event: Event) {
  event.preventDefault();
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.focus();
  }
}

// A name field that saves on submit. A missing name and one another collection already has are
// explained under the field; the field shakes and keeps the focus.
function NameForm({
  label,
  initialName,
  submitLabel,
  submitIcon,
  save,
  onNamed,
}: {
  label: string;
  initialName: string;
  submitLabel: string;
  submitIcon: ReactNode;
  save: (name: string) => Promise<Naming>;
  onNamed: (collection: Collection) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [refusal, setRefusal] = useState<"missing" | "name_taken">();
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const errorId = useId();
  const naming = useMutation({
    mutationFn: save,
    onSuccess: async (result) => {
      if ("failure" in result) {
        refuse(result.failure);
        return;
      }
      await onNamed(result.named);
    },
  });

  function refuse(reason: "missing" | "name_taken") {
    setRefusal(reason);
    if (field.current) {
      field.current.focus();
      shake(field.current);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() === "") {
      refuse("missing");
      return;
    }
    naming.mutate(name);
  }

  return (
    <form className="grid gap-3" onSubmit={handleSubmit} noValidate>
      <div className="grid gap-1.5">
        <Label htmlFor={fieldId}>{label}</Label>
        <Input
          ref={field}
          id={fieldId}
          value={name}
          maxLength={collectionNameMaxLength}
          autoComplete="off"
          enterKeyHint="done"
          placeholder={t("collections.name.placeholder")}
          onChange={(event) => {
            setName(event.target.value);
            setRefusal(undefined);
          }}
          aria-invalid={refusal === undefined ? undefined : true}
          aria-describedby={refusal === undefined ? undefined : errorId}
          data-testid="collection-name-input"
        />
        {refusal === undefined ? null : (
          <span
            id={errorId}
            role="alert"
            className={failureClass}
            data-testid="collection-name-error"
            data-reason={refusal}
          >
            {t(`collections.name.${refusal === "missing" ? "missing" : "taken"}`)}
          </span>
        )}
      </div>
      {naming.isError ? (
        <span role="alert" className={failureClass}>
          {t("collections.failed")}
        </span>
      ) : null}
      <Button type="submit" disabled={naming.isPending} data-testid="collection-name-save">
        {submitIcon}
        {submitLabel}
      </Button>
    </form>
  );
}

// Creates a collection and opens it, or renames the given one.
export function CollectionNameSheet({
  open,
  collection,
  onClose,
}: {
  open: boolean;
  collection?: Collection;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <SheetContent data-testid="collection-name-sheet">
        <SheetTitle>{t(collection ? "collections.rename.title" : "collections.new")}</SheetTitle>
        <SheetDescription className="mt-[-8px] whitespace-normal text-[14px] text-ink-2">
          {t(collection ? "collections.rename.description" : "collections.create.description")}
        </SheetDescription>
        {collection ? (
          <NameForm
            label={t("collections.name.label")}
            initialName={collection.name}
            submitLabel={t("collections.rename.confirm")}
            submitIcon={<Pencil aria-hidden="true" />}
            save={(name) => renameCollection({ id: collection.id, name })}
            onNamed={async () => {
              onClose();
              await queryClient.invalidateQueries({ queryKey: projectsKey });
            }}
          />
        ) : (
          <NameForm
            label={t("collections.name.label")}
            initialName=""
            submitLabel={t("collections.create.confirm")}
            submitIcon={<FolderPlus aria-hidden="true" />}
            save={createCollection}
            onNamed={async (created) => {
              await queryClient.invalidateQueries({ queryKey: projectsKey });
              onClose();
              await navigate({
                to: "/ideas/collections/$collectionId",
                params: { collectionId: created.id },
              });
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

// Where ideas were before a move, one entry per collection, so that undoing can put them back.
type Origin = { collection: Collection | null; projectIds: string[] };

function originsOf(projects: Project[]): Origin[] {
  const origins = new Map<string | null, Origin>();
  for (const project of projects) {
    const key = project.collection?.id ?? null;
    const origin = origins.get(key);
    if (origin) {
      origin.projectIds.push(project.id);
    } else {
      origins.set(key, { collection: project.collection, projectIds: [project.id] });
    }
  }
  return [...origins.values()];
}

// Puts every idea back into the collection it came from, or takes it out of the target again if
// it came from outside every collection.
function putBack(origins: Origin[], target: Collection | null) {
  return Promise.all(
    origins.map(({ collection, projectIds }) => {
      if (collection !== null) {
        return moveIntoCollection({ collectionId: collection.id, projectIds });
      }
      if (target === null) {
        throw new Error("Ideas from outside every collection cannot have been taken out of one");
      }
      return Promise.all(
        projectIds.map((projectId) => takeOutOfCollection({ collectionId: target.id, projectId })),
      );
    }),
  );
}

function isInCollection(project: Project): project is Project & { collection: Collection } {
  return project.collection !== null;
}

function MoveChoices({ projects, onMoved }: { projects: Project[]; onMoved: () => void }) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const { data: collections } = useSuspenseQuery(collectionsQuery);
  const inCollections = projects.filter(isInCollection);
  // A collection that already holds every idea is where they are; one that holds only some of
  // them still takes the others.
  const [first] = projects;
  const shared = first?.collection ?? null;
  const currentId =
    shared !== null && projects.every((project) => project.collection?.id === shared.id)
      ? shared.id
      : undefined;
  const move = useMutation({
    mutationFn: async (target: Collection | null) => {
      if (target !== null) {
        const moving = projects.filter((project) => project.collection?.id !== target.id);
        await moveIntoCollection({
          collectionId: target.id,
          projectIds: moving.map((project) => project.id),
        });
        return {
          message: t("collections.move.moved", { name: target.name, count: moving.length }),
          undo: () => putBack(originsOf(moving), target),
        };
      }
      await Promise.all(
        inCollections.map((project) =>
          takeOutOfCollection({ collectionId: project.collection.id, projectId: project.id }),
        ),
      );
      const origins = originsOf(inCollections);
      const [only] = origins;
      return {
        message:
          origins.length === 1 && only?.collection
            ? t("collections.move.takenOut", {
                name: only.collection.name,
                count: inCollections.length,
              })
            : t("collections.move.takenOutOfSeveral", { count: inCollections.length }),
        undo: () => putBack(origins, null),
      };
    },
    onSuccess: ({ message, undo }) => {
      onMoved();
      showUndo(message, undo);
    },
    // A collection created for the move is listed even when the move itself failed.
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectsKey }),
  });
  const sorted = collections.toSorted(byName(i18n.language));

  return (
    <>
      <div className="grid gap-0.5">
        <SheetTitle>{t("collections.move.title")}</SheetTitle>
        <SheetDescription className="mt-0">
          {projects.length === 1 && first
            ? first.title
            : t("collections.count", { count: projects.length })}
        </SheetDescription>
      </div>
      {sorted.length === 0 && inCollections.length === 0 ? null : (
        <ul
          className="-m-1 grid max-h-[40dvh] list-none gap-1 overflow-y-auto p-1"
          data-testid="collection-choices"
        >
          {sorted.map((collection) => {
            const current = collection.id === currentId;
            return (
              <li key={collection.id}>
                <button
                  type="button"
                  className={cn(
                    "flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-[14px] px-3.5 text-left font-semibold text-[15px] transition-colors hover:bg-surface-2 disabled:cursor-default",
                    current && "bg-accent-soft text-accent-text hover:bg-accent-soft",
                  )}
                  disabled={current || move.isPending}
                  aria-current={current || undefined}
                  onClick={() => move.mutate(collection)}
                  data-testid="collection-choice"
                  data-collection-id={collection.id}
                >
                  <Folder className="size-[18px] flex-none" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{collection.name}</span>
                  {current ? <Check className="size-[18px] flex-none" aria-hidden="true" /> : null}
                </button>
              </li>
            );
          })}
          {inCollections.length === 0 ? null : (
            <li>
              <button
                type="button"
                className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-[14px] px-3.5 text-left font-semibold text-[15px] text-ink-2 transition-colors hover:bg-surface-2"
                disabled={move.isPending}
                onClick={() => move.mutate(null)}
                data-testid="collection-choice-none"
              >
                <FolderOutput className="size-[18px] flex-none" aria-hidden="true" />
                {t("collections.move.none")}
              </button>
            </li>
          )}
        </ul>
      )}
      {move.isError ? (
        <span role="alert" className={failureClass}>
          {t("collections.failed")}
        </span>
      ) : null}
      <div className="grid gap-3 border-line border-t pt-4">
        <NameForm
          label={t("collections.move.newLabel")}
          initialName=""
          submitLabel={t("collections.move.createAndMove")}
          submitIcon={<FolderPlus aria-hidden="true" />}
          save={createCollection}
          onNamed={async (created) => {
            move.mutate(created);
          }}
        />
      </div>
    </>
  );
}

// Moves one or several ideas into a collection, into a new one, or out of the ones they are in.
// Closing the sheet without a move leaves everything as it was; onMoved follows a move.
export function MoveToCollectionSheet({
  projects,
  onClose,
  onMoved,
}: {
  projects: Project[] | undefined;
  onClose: () => void;
  onMoved: () => void;
}) {
  // The sheet keeps showing the last ideas while it slides out after closing.
  const [shown, setShown] = useState(projects);
  if (projects !== undefined && projects !== shown) {
    setShown(projects);
  }
  return (
    <Sheet
      open={projects !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <SheetContent
        onOpenAutoFocus={focusSheet}
        className="outline-none"
        data-testid="move-to-collection-sheet"
      >
        {shown ? <MoveChoices projects={shown} onMoved={onMoved} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function IdeaPicker({ collection, onDone }: { collection: Collection; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const showUndo = useUndoToast();
  const { data: ideas } = useSuspenseQuery(ideasQuery);
  const loose = ideas.filter((idea) => idea.collection === null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const add = useMutation({
    mutationFn: (projectIds: string[]) =>
      moveIntoCollection({ collectionId: collection.id, projectIds }),
    onSuccess: async (_result, projectIds) => {
      onDone();
      // The ideas came from outside every collection, so undoing takes them out again.
      showUndo(
        t("collections.add.added", { count: projectIds.length, name: collection.name }),
        () =>
          Promise.all(
            projectIds.map((projectId) =>
              takeOutOfCollection({ collectionId: collection.id, projectId }),
            ),
          ),
      );
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    },
  });

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  }

  return (
    <>
      <div className="grid gap-0.5">
        <SheetTitle>{t("collections.add.title")}</SheetTitle>
        <SheetDescription className="mt-0">
          {t("collections.add.description", { name: collection.name })}
        </SheetDescription>
      </div>
      {loose.length === 0 ? (
        <p className="m-0 text-[14px] text-ink-2" data-testid="idea-picker-empty">
          {t("collections.add.none")}
        </p>
      ) : (
        <ul
          className="-m-1 grid max-h-[50dvh] list-none gap-1 overflow-y-auto p-1"
          data-testid="idea-picker"
        >
          {loose.map((idea) => (
            <li key={idea.id}>
              <label
                className="flex min-h-14 cursor-pointer items-center gap-3 rounded-[14px] px-2.5 py-1.5 transition-colors hover:bg-surface-2 has-checked:bg-accent-soft"
                data-testid="idea-picker-option"
                data-project-id={idea.id}
              >
                <input
                  type="checkbox"
                  className="size-5 flex-none cursor-pointer accent-[var(--pp-accent)]"
                  checked={chosen.has(idea.id)}
                  onChange={() => toggle(idea.id)}
                />
                <ProjectCover project={idea} className="size-10 flex-none rounded-[10px]" />
                <span className="min-w-0 flex-1 truncate font-semibold text-[15px]">
                  {idea.title}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {add.isError ? (
        <span role="alert" className={failureClass}>
          {t("collections.failed")}
        </span>
      ) : null}
      <Button
        size="lg"
        disabled={chosen.size === 0 || add.isPending}
        onClick={() => add.mutate([...chosen])}
        data-testid="idea-picker-confirm"
      >
        <FolderPlus aria-hidden="true" />
        {t("collections.add.confirm", { count: chosen.size })}
      </Button>
    </>
  );
}

// Moves several ideas from outside every collection into this one at once.
export function AddIdeasSheet({
  collection,
  open,
  onClose,
}: {
  collection: Collection;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <SheetContent
        onOpenAutoFocus={focusSheet}
        className="outline-none"
        data-testid="add-ideas-sheet"
      >
        {/* The content unmounts once the sheet is closed, so every opening starts with nothing chosen. */}
        {open ? <IdeaPicker collection={collection} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

// Deleting a collection keeps its ideas; they are loose ideas again afterwards.
export function DeleteCollectionSheet({
  collection,
  ideaCount,
  open,
  onClose,
}: {
  collection: Collection;
  ideaCount: number;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: deleteCollection,
    onSuccess: async () => {
      onClose();
      await navigate({ to: "/ideas" });
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    },
  });

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          remove.reset();
          onClose();
        }
      }}
    >
      <SheetContent data-testid="delete-collection-dialog">
        <SheetTitle>{t("collections.delete.title")}</SheetTitle>
        <SheetDescription className="mt-[-8px] whitespace-normal text-[14px] text-ink-2">
          {t("collections.delete.description", { name: collection.name, count: ideaCount })}
        </SheetDescription>
        {remove.isError ? (
          <span role="alert" className={failureClass}>
            {t("collections.delete.failed")}
          </span>
        ) : null}
        <div className="flex justify-end gap-2.5">
          <Button variant="secondary" onClick={onClose}>
            {t("collections.delete.cancel")}
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate(collection.id)}
            data-testid="delete-collection-confirm"
          >
            <Trash2 aria-hidden="true" />
            {t("collections.delete.confirm")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
