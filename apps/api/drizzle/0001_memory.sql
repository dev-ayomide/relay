CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."block_label" AS ENUM('brand', 'voice', 'goals', 'rules');--> statement-breakpoint
CREATE TYPE "public"."memory_kind" AS ENUM('preference', 'fact', 'constraint', 'entity', 'lesson');--> statement-breakpoint
CREATE TYPE "public"."memory_op" AS ENUM('add', 'update', 'supersede', 'forget', 'recall', 'edit_block');--> statement-breakpoint
CREATE TYPE "public"."memory_source" AS ENUM('user', 'system', 'agent', 'site', 'external');--> statement-breakpoint
CREATE TABLE "core_block" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"label" "block_label" NOT NULL,
	"text" text NOT NULL,
	"char_limit" integer NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"source" "memory_source" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"superseded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lesson_evidence" (
	"lesson_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"direction" smallint NOT NULL,
	"weight" real DEFAULT 1 NOT NULL,
	CONSTRAINT "lesson_evidence_lesson_id_artifact_id_pk" PRIMARY KEY("lesson_id","artifact_id")
);
--> statement-breakpoint
CREATE TABLE "memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "memory_kind" NOT NULL,
	"text" text NOT NULL,
	"entities" text[] DEFAULT '{}'::text[] NOT NULL,
	"importance" real DEFAULT 0.5 NOT NULL,
	"confidence" real DEFAULT 1 NOT NULL,
	"source" "memory_source" NOT NULL,
	"source_ref" text,
	"valid_from" timestamp with time zone DEFAULT now() NOT NULL,
	"invalid_at" timestamp with time zone,
	"superseded_by" uuid,
	"embedding" vector(1024),
	"tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', "text")) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "memory_event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"op" "memory_op" NOT NULL,
	"target_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"source" "memory_source" NOT NULL,
	"run_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "observation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"text" text NOT NULL,
	"covers_from" timestamp with time zone NOT NULL,
	"covers_to" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artifact" ADD COLUMN "embedding" vector(1024);--> statement-breakpoint
ALTER TABLE "artifact" ADD COLUMN "tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "title"), 'A') || setweight(jsonb_to_tsvector('english', "body", '["string"]'), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "run" ADD COLUMN "context_usage" jsonb;--> statement-breakpoint
ALTER TABLE "core_block" ADD CONSTRAINT "core_block_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_evidence" ADD CONSTRAINT "lesson_evidence_lesson_id_memory_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."memory"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_evidence" ADD CONSTRAINT "lesson_evidence_artifact_id_artifact_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_event" ADD CONSTRAINT "memory_event_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_event" ADD CONSTRAINT "memory_event_run_id_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observation" ADD CONSTRAINT "observation_thread_id_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."thread"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_block_live" ON "core_block" USING btree ("project_id","label") WHERE "core_block"."superseded_at" is null;--> statement-breakpoint
CREATE INDEX "memory_live" ON "memory" USING btree ("project_id","kind") WHERE "memory"."invalid_at" is null;--> statement-breakpoint
CREATE INDEX "memory_tsv" ON "memory" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "memory_embedding" ON "memory" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "memory_event_project_id_at_index" ON "memory_event" USING btree ("project_id","at");--> statement-breakpoint
CREATE INDEX "observation_thread_id_covers_to_index" ON "observation" USING btree ("thread_id","covers_to");--> statement-breakpoint
CREATE INDEX "artifact_tsv" ON "artifact" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "artifact_embedding" ON "artifact" USING hnsw ("embedding" vector_cosine_ops);