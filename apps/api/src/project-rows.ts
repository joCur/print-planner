import type { FilamentInput, PlateInput, Project } from "@print-planner/contracts";
import {
  and,
  collection,
  type Database,
  eq,
  filament,
  notExists,
  plate,
  printJob,
} from "@print-planner/db";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Plates and filaments are stored in the order given; their position is the index in the list.
export async function insertPlatesAndFilaments(
  tx: Transaction,
  projectId: string,
  rows: { plates: PlateInput[]; filaments: FilamentInput[] },
) {
  if (rows.plates.length > 0) {
    await tx
      .insert(plate)
      .values(rows.plates.map((row, position) => ({ ...row, projectId, position })));
  }
  if (rows.filaments.length > 0) {
    await tx
      .insert(filament)
      .values(rows.filaments.map((row, position) => ({ ...row, projectId, position })));
  }
}

// New projects can only go into a collection of their own user.
export async function ownsCollection(
  tx: Transaction,
  userId: string,
  collectionId: string,
): Promise<boolean> {
  const [owned] = await tx
    .select({ id: collection.id })
    .from(collection)
    .where(and(eq(collection.id, collectionId), eq(collection.userId, userId)));
  return owned !== undefined;
}

export function fileKey(userId: string, fileId: string): string {
  return `${userId}/${fileId}`;
}

// The name the file was uploaded with, encoded for browsers that read it that way, and with every
// character outside printable ASCII replaced for the ones that do not.
export function attachmentDisposition(name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

export const projectDetails = {
  plates: { orderBy: (row, { asc }) => [asc(row.position)] },
  filaments: { orderBy: (row, { asc }) => [asc(row.position)] },
  threemfFile: { columns: { name: true, size: true } },
  collectionProject: { columns: {}, with: { collection: { columns: { id: true, name: true } } } },
} satisfies NonNullable<
  NonNullable<Parameters<Database["query"]["project"]["findMany"]>[0]>["with"]
>;

type ProjectRow = Awaited<ReturnType<typeof findProjects>>[number];

// Every read is scoped to one user. An id narrows it to that project; ideas keeps only projects
// that have never been queued.
export function findProjects(
  db: Database,
  userId: string,
  filter: { id?: string; ideas?: true } = {},
) {
  return db.query.project.findMany({
    where: (row, { and, eq }) =>
      and(
        eq(row.userId, userId),
        filter.id === undefined ? undefined : eq(row.id, filter.id),
        filter.ideas
          ? notExists(
              db.select({ id: printJob.id }).from(printJob).where(eq(printJob.projectId, row.id)),
            )
          : undefined,
      ),
    orderBy: (row, { desc }) => [desc(row.createdAt)],
    with: projectDetails,
  });
}

export function toProject(row: ProjectRow): Project {
  const plates = row.plates.map(({ estimatedMinutes, filamentGrams }) => ({
    estimatedMinutes,
    filamentGrams,
  }));
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    source: row.source,
    estimateOrigin: row.estimateOrigin,
    plates,
    filaments: row.filaments.map(({ type, color, grams }) => ({ type, color, grams })),
    totalMinutes: plates.reduce((sum, { estimatedMinutes }) => sum + estimatedMinutes, 0),
    link: row.sourceUrl,
    dueDate: row.dueDate,
    external:
      row.externalModelId !== null && row.externalProfileId !== null
        ? { modelId: row.externalModelId, profileId: row.externalProfileId }
        : null,
    coverId: row.coverFileId,
    threemf: row.threemfFile,
    collection: row.collectionProject === null ? null : row.collectionProject.collection,
    createdAt: row.createdAt.toISOString(),
  };
}
