CREATE TYPE "public"."post_platform" AS ENUM('facebook', 'instagram', 'tiktok');--> statement-breakpoint
CREATE TYPE "public"."post_status" AS ENUM('scheduled', 'posting', 'published', 'draft', 'processing', 'failed', 'unsure', 'cancelled');--> statement-breakpoint
CREATE TABLE "post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"thread_id" uuid,
	"platform" "post_platform" NOT NULL,
	"caption" text NOT NULL,
	"media_id" text,
	"visibility" text,
	"plan_item_id" text,
	"scheduled_for" timestamp with time zone NOT NULL,
	"status" "post_status" DEFAULT 'scheduled' NOT NULL,
	"external_id" text,
	"url" text,
	"error" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"posted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_thread_id_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_project_id_scheduled_for_index" ON "post" USING btree ("project_id","scheduled_for");--> statement-breakpoint
CREATE INDEX "post_status_index" ON "post" USING btree ("status");