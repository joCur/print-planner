CREATE TYPE "public"."estimate_origin" AS ENUM('makerworld', 'threemf', 'manual');--> statement-breakpoint
CREATE TYPE "public"."project_source" AS ENUM('makerworld', 'manual');--> statement-breakpoint
CREATE TABLE "filament" (
	"project_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" text NOT NULL,
	"color" text NOT NULL,
	"grams" double precision NOT NULL,
	CONSTRAINT "filament_project_id_position_pk" PRIMARY KEY("project_id","position")
);
--> statement-breakpoint
CREATE TABLE "plate" (
	"project_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"estimated_minutes" integer NOT NULL,
	"filament_grams" double precision NOT NULL,
	CONSTRAINT "plate_project_id_position_pk" PRIMARY KEY("project_id","position")
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"notes" text,
	"source" "project_source" NOT NULL,
	"estimate_origin" "estimate_origin" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "filament" ADD CONSTRAINT "filament_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plate" ADD CONSTRAINT "plate_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_user_id_idx" ON "project" USING btree ("user_id");