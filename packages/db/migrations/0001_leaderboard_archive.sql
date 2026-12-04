CREATE TABLE "dq"."lb_archive" (
	"metric" text NOT NULL,
	"period_key" text NOT NULL,
	"scope" text NOT NULL,
	"user_id" text NOT NULL,
	"value" bigint NOT NULL,
	"rank" integer NOT NULL,
	"archived_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lb_archive_metric_period_key_scope_user_id_pk" PRIMARY KEY("metric","period_key","scope","user_id")
);
--> statement-breakpoint
CREATE INDEX "lb_archive_rank_idx" ON "dq"."lb_archive" USING btree ("metric","period_key","scope","rank");