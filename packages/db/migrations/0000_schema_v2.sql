CREATE SCHEMA IF NOT EXISTS "dq";
--> statement-breakpoint
CREATE TYPE "dq"."github_account_status" AS ENUM('active', 'needs_reauth', 'revoked');--> statement-breakpoint
CREATE TYPE "dq"."job_run_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "dq"."points_source" AS ENUM('github', 'achievement', 'game', 'gsoc');--> statement-breakpoint
CREATE TYPE "dq"."user_role" AS ENUM('user', 'admin');--> statement-breakpoint
CREATE TABLE "dq"."contribution_days" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"count" integer NOT NULL,
	"private_count" integer DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contribution_days_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "dq"."feature_flags" (
	"key" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."github_accounts" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"github_id" bigint NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text,
	"expires_at" timestamp with time zone,
	"refresh_expires_at" timestamp with time zone,
	"permissions" jsonb,
	"key_version" integer NOT NULL,
	"status" "dq"."github_account_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"job_id" text,
	"status" "dq"."job_run_status" NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_ms" integer,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "dq"."lb_entries" (
	"metric" text NOT NULL,
	"period_key" text NOT NULL,
	"scope" text NOT NULL,
	"user_id" text NOT NULL,
	"value" bigint NOT NULL,
	"rank" integer NOT NULL,
	CONSTRAINT "lb_entries_metric_period_key_scope_user_id_pk" PRIMARY KEY("metric","period_key","scope","user_id")
);
--> statement-breakpoint
CREATE TABLE "dq"."points_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"source" "dq"."points_source" NOT NULL,
	"amount" integer NOT NULL,
	"ref" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."profile_snapshots" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	"stats" jsonb NOT NULL,
	"followers" integer DEFAULT 0 NOT NULL,
	"stars" integer DEFAULT 0 NOT NULL,
	"repos" integer DEFAULT 0 NOT NULL,
	"top_languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"user_agent" text,
	"ip_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."source_health" (
	"source" text PRIMARY KEY NOT NULL,
	"last_ok" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."sync_state" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"last_full_sync" timestamp with time zone,
	"last_incremental" timestamp with time zone,
	"cursor" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."user_achievements" (
	"user_id" uuid NOT NULL,
	"code" text NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"unlocked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_achievements_user_id_code_pk" PRIMARY KEY("user_id","code")
);
--> statement-breakpoint
CREATE TABLE "dq"."users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"github_id" bigint NOT NULL,
	"login" text NOT NULL,
	"name" text,
	"avatar_url" text,
	"country" text,
	"role" "dq"."user_role" DEFAULT 'user' NOT NULL,
	"show_private_contributions" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dq"."contribution_days" ADD CONSTRAINT "contribution_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."github_accounts" ADD CONSTRAINT "github_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."points_ledger" ADD CONSTRAINT "points_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."profile_snapshots" ADD CONSTRAINT "profile_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."sync_state" ADD CONSTRAINT "sync_state_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."user_achievements" ADD CONSTRAINT "user_achievements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "contribution_days_date_idx" ON "dq"."contribution_days" USING btree ("date");--> statement-breakpoint
CREATE INDEX "github_accounts_expires_idx" ON "dq"."github_accounts" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "job_runs_job_idx" ON "dq"."job_runs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "lb_entries_rank_idx" ON "dq"."lb_entries" USING btree ("metric","period_key","scope","rank");--> statement-breakpoint
CREATE UNIQUE INDEX "points_ledger_ref_uq" ON "dq"."points_ledger" USING btree ("user_id","source","ref");--> statement-breakpoint
CREATE INDEX "points_ledger_time_idx" ON "dq"."points_ledger" USING btree ("occurred_at");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "dq"."sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "dq"."sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_github_id_uq" ON "dq"."users" USING btree ("github_id");--> statement-breakpoint
CREATE INDEX "users_login_idx" ON "dq"."users" USING btree (lower("login"));