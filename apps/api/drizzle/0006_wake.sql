CREATE TYPE "public"."signal_status" AS ENUM('new', 'suggested', 'held', 'dropped');--> statement-breakpoint
CREATE TYPE "public"."suggestion_status" AS ENUM('preparing', 'sent', 'done', 'dismissed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."watch_kind" AS ENUM('account', 'topic');--> statement-breakpoint
CREATE TABLE "metric_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"hours" integer NOT NULL,
	"views" integer,
	"likes" integer DEFAULT 0 NOT NULL,
	"comments" integer DEFAULT 0 NOT NULL,
	"shares" integer DEFAULT 0 NOT NULL,
	"saves" integer,
	"vs_normal" real,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"importance" real NOT NULL,
	"urgency" real NOT NULL,
	"certainty" real NOT NULL,
	"score" real DEFAULT 0 NOT NULL,
	"summary" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "signal_status" DEFAULT 'new' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "suggestion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"signal_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"thread_id" uuid,
	"status" "suggestion_status" DEFAULT 'preparing' NOT NULL,
	"example" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "watch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "watch_kind" NOT NULL,
	"platform" text DEFAULT 'tiktok' NOT NULL,
	"value" text NOT NULL,
	"last_checked_at" timestamp with time zone,
	"seen" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "metric_snapshot" ADD CONSTRAINT "metric_snapshot_post_id_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metric_snapshot" ADD CONSTRAINT "metric_snapshot_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signal" ADD CONSTRAINT "signal_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion" ADD CONSTRAINT "suggestion_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion" ADD CONSTRAINT "suggestion_signal_id_signal_id_fk" FOREIGN KEY ("signal_id") REFERENCES "public"."signal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestion" ADD CONSTRAINT "suggestion_thread_id_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."thread"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watch" ADD CONSTRAINT "watch_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "metric_snapshot_post_id_hours_index" ON "metric_snapshot" USING btree ("post_id","hours");--> statement-breakpoint
CREATE INDEX "metric_snapshot_project_id_taken_at_index" ON "metric_snapshot" USING btree ("project_id","taken_at");--> statement-breakpoint
CREATE INDEX "signal_project_id_key_created_at_index" ON "signal" USING btree ("project_id","key","created_at");--> statement-breakpoint
CREATE INDEX "signal_status_index" ON "signal" USING btree ("status");--> statement-breakpoint
CREATE INDEX "suggestion_project_id_created_at_index" ON "suggestion" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "suggestion_signal_id_index" ON "suggestion" USING btree ("signal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "watch_project_id_kind_platform_value_index" ON "watch" USING btree ("project_id","kind","platform","value");