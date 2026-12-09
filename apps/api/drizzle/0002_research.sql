CREATE TABLE "research_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"about" text NOT NULL,
	"query" text NOT NULL,
	"posts" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "research_snapshot_platform_about_query_index" ON "research_snapshot" USING btree ("platform","about","query");--> statement-breakpoint
CREATE INDEX "research_snapshot_expires_at_index" ON "research_snapshot" USING btree ("expires_at");