CREATE TABLE "dq"."gsoc_org_years" (
	"org_id" integer NOT NULL,
	"year" integer NOT NULL,
	"projects_count" integer DEFAULT 0 NOT NULL,
	"projects_url" text,
	CONSTRAINT "gsoc_org_years_org_id_year_pk" PRIMARY KEY("org_id","year")
);
--> statement-breakpoint
CREATE TABLE "dq"."gsoc_orgs" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"url" text,
	"image_url" text,
	"image_background_color" text,
	"category" text,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"technologies" text[] DEFAULT '{}'::text[] NOT NULL,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"github_org" text,
	"github_org_source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."gsoc_projects" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"year" integer NOT NULL,
	"title" text NOT NULL,
	"short_description" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"student_name" text,
	"code_url" text,
	"project_url" text
);
--> statement-breakpoint
CREATE TABLE "dq"."issues" (
	"key" text PRIMARY KEY NOT NULL,
	"github_id" bigint,
	"repo_full_name" text NOT NULL,
	"repo_owner" text NOT NULL,
	"repo_id" bigint,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"labels" text[] DEFAULT '{}'::text[] NOT NULL,
	"difficulty" text,
	"author" text,
	"assignees" integer DEFAULT 0 NOT NULL,
	"comments" integer DEFAULT 0 NOT NULL,
	"linked_pr" boolean DEFAULT false NOT NULL,
	"is_bounty" boolean DEFAULT false NOT NULL,
	"bounty_amount_cents" integer,
	"bounty_currency" text,
	"bounty_confidence" real,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"issue_created_at" timestamp with time zone,
	"issue_updated_at" timestamp with time zone,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state_checked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dq"."repo_star_history" (
	"repo_id" bigint NOT NULL,
	"date" date NOT NULL,
	"stars" integer NOT NULL,
	CONSTRAINT "repo_star_history_repo_id_date_pk" PRIMARY KEY("repo_id","date")
);
--> statement-breakpoint
CREATE TABLE "dq"."repos" (
	"id" bigint PRIMARY KEY NOT NULL,
	"full_name" text NOT NULL,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"language" text,
	"topics" text[] DEFAULT '{}'::text[] NOT NULL,
	"license" text,
	"stars" integer DEFAULT 0 NOT NULL,
	"forks" integer DEFAULT 0 NOT NULL,
	"open_issues" integer DEFAULT 0 NOT NULL,
	"good_first_issues" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"homepage" text,
	"owner_avatar_url" text,
	"gsoc_org_id" integer,
	"repo_created_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"crawled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."saved_filters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"query" jsonb NOT NULL,
	"alert" text DEFAULT 'none' NOT NULL,
	"last_checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"new_matches" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dq"."gsoc_org_years" ADD CONSTRAINT "gsoc_org_years_org_id_gsoc_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "dq"."gsoc_orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."gsoc_projects" ADD CONSTRAINT "gsoc_projects_org_id_gsoc_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "dq"."gsoc_orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."issues" ADD CONSTRAINT "issues_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "dq"."repos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."repo_star_history" ADD CONSTRAINT "repo_star_history_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "dq"."repos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."repos" ADD CONSTRAINT "repos_gsoc_org_id_gsoc_orgs_id_fk" FOREIGN KEY ("gsoc_org_id") REFERENCES "dq"."gsoc_orgs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."saved_filters" ADD CONSTRAINT "saved_filters_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gsoc_org_years_year_idx" ON "dq"."gsoc_org_years" USING btree ("year");--> statement-breakpoint
CREATE UNIQUE INDEX "gsoc_orgs_slug_uq" ON "dq"."gsoc_orgs" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "gsoc_orgs_name_uq" ON "dq"."gsoc_orgs" USING btree ("name");--> statement-breakpoint
CREATE INDEX "gsoc_orgs_github_org_idx" ON "dq"."gsoc_orgs" USING btree (lower("github_org"));--> statement-breakpoint
CREATE INDEX "gsoc_projects_org_year_idx" ON "dq"."gsoc_projects" USING btree ("org_id","year");--> statement-breakpoint
CREATE INDEX "issues_open_created_idx" ON "dq"."issues" USING btree ("state","issue_created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "issues_open_updated_idx" ON "dq"."issues" USING btree ("state","issue_updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "issues_bounty_idx" ON "dq"."issues" USING btree ("state","bounty_amount_cents" DESC NULLS LAST) WHERE "dq"."issues"."is_bounty";--> statement-breakpoint
CREATE INDEX "issues_labels_idx" ON "dq"."issues" USING gin ("labels");--> statement-breakpoint
CREATE INDEX "issues_repo_idx" ON "dq"."issues" USING btree ("repo_id");--> statement-breakpoint
CREATE INDEX "issues_owner_idx" ON "dq"."issues" USING btree (lower("repo_owner"));--> statement-breakpoint
CREATE INDEX "issues_state_checked_idx" ON "dq"."issues" USING btree ("state_checked_at");--> statement-breakpoint
CREATE INDEX "issues_first_seen_idx" ON "dq"."issues" USING btree ("first_seen_at");--> statement-breakpoint
CREATE INDEX "repo_star_history_date_idx" ON "dq"."repo_star_history" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "repos_full_name_uq" ON "dq"."repos" USING btree (lower("full_name"));--> statement-breakpoint
CREATE INDEX "repos_stars_idx" ON "dq"."repos" USING btree ("stars" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "repos_language_stars_idx" ON "dq"."repos" USING btree ("language","stars" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "repos_owner_idx" ON "dq"."repos" USING btree (lower("owner"));--> statement-breakpoint
CREATE INDEX "repos_topics_idx" ON "dq"."repos" USING gin ("topics");--> statement-breakpoint
CREATE INDEX "repos_gsoc_idx" ON "dq"."repos" USING btree ("gsoc_org_id");--> statement-breakpoint
CREATE INDEX "repos_pushed_idx" ON "dq"."repos" USING btree ("pushed_at");--> statement-breakpoint
CREATE INDEX "saved_filters_user_idx" ON "dq"."saved_filters" USING btree ("user_id");