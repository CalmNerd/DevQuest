CREATE TABLE "dq"."rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dq"."users" ADD COLUMN "claimed" boolean DEFAULT true NOT NULL;