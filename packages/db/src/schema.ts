import {
  estimateOrigins,
  importDestinations,
  jobStatuses,
  languages,
  projectSources,
} from "@print-planner/contracts";
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// The four tables below are the ones Better Auth's core requires; their keys and columns follow
// its field names so the Drizzle adapter can map them without per-field configuration.

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const language = pgEnum("language", languages);
export const importDestination = pgEnum("import_destination", importDestinations);

// One row per user, written on the first change; a user without one has the defaults.
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  language: language("language"),
  importDestination: importDestination("import_destination").notNull().default("ideas"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectSource = pgEnum("project_source", projectSources);
export const estimateOrigin = pgEnum("estimate_origin", estimateOrigins);

// A stored file's bytes live in the storage volume under its owner and id; this row holds what
// the bytes alone do not tell.
export const file = pgTable(
  "file",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    size: integer("size").notNull(),
    mediaType: text("media_type").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("file_user_id_idx").on(table.userId)],
);

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    notes: text("notes"),
    source: projectSource("source").notNull(),
    estimateOrigin: estimateOrigin("estimate_origin").notNull(),
    // Set for imported projects only.
    externalModelId: text("external_model_id"),
    externalProfileId: text("external_profile_id"),
    // The model's web page: the MakerWorld page of an imported project, any page for a manual one.
    sourceUrl: text("source_url"),
    dueDate: date("due_date", { mode: "string" }),
    coverFileId: uuid("cover_file_id").references(() => file.id),
    threemfFileId: uuid("threemf_file_id").references(() => file.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("project_user_id_idx").on(table.userId)],
);

export const plate = pgTable(
  "plate",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    estimatedMinutes: integer("estimated_minutes").notNull(),
    filamentGrams: doublePrecision("filament_grams").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.position] })],
);

export const filament = pgTable(
  "filament",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: text("type").notNull(),
    color: text("color").notNull(),
    grams: doublePrecision("grams").notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.position] })],
);

export const jobStatus = pgEnum("job_status", jobStatuses);

export const printJob = pgTable(
  "print_job",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // A project's jobs go with it; a job never outlives the project it prints.
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    status: jobStatus("status").notNull(),
    position: integer("position").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("print_job_user_id_position_idx").on(table.userId, table.position),
    index("print_job_project_id_idx").on(table.projectId),
  ],
);

export const collection = pgTable(
  "collection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("collection_user_id_name_idx").on(table.userId, sql`lower(${table.name})`),
  ],
);

// Which collection keeps a project. A table of its own, so that a project in several collections
// stays possible without moving data; the unique project id keeps every project in one for now.
export const collectionProject = pgTable(
  "collection_project",
  {
    collectionId: uuid("collection_id")
      .notNull()
      .references(() => collection.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.collectionId, table.projectId] }),
    uniqueIndex("collection_project_project_id_idx").on(table.projectId),
  ],
);

export const projectRelations = relations(project, ({ many, one }) => ({
  plates: many(plate),
  filaments: many(filament),
  jobs: many(printJob),
  threemfFile: one(file, { fields: [project.threemfFileId], references: [file.id] }),
  collectionProject: one(collectionProject),
}));

export const collectionProjectRelations = relations(collectionProject, ({ one }) => ({
  collection: one(collection, {
    fields: [collectionProject.collectionId],
    references: [collection.id],
  }),
  project: one(project, { fields: [collectionProject.projectId], references: [project.id] }),
}));

export const printJobRelations = relations(printJob, ({ one }) => ({
  project: one(project, { fields: [printJob.projectId], references: [project.id] }),
}));

export const plateRelations = relations(plate, ({ one }) => ({
  project: one(project, { fields: [plate.projectId], references: [project.id] }),
}));

export const filamentRelations = relations(filament, ({ one }) => ({
  project: one(project, { fields: [filament.projectId], references: [project.id] }),
}));
