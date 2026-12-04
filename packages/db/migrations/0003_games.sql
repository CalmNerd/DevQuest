CREATE TYPE "dq"."duel_status" AS ENUM('active', 'finished', 'abandoned');--> statement-breakpoint
CREATE TYPE "dq"."game_mode" AS ENUM('solo', 'daily', 'duel');--> statement-breakpoint
CREATE TABLE "dq"."daily_seeds" (
	"day" text PRIMARY KEY NOT NULL,
	"game" text NOT NULL,
	"seed" text NOT NULL,
	"difficulty" integer DEFAULT 2 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."duel_answers" (
	"match_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"answer" integer,
	"correct" boolean NOT NULL,
	"time_ms" integer NOT NULL,
	"points" integer NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "duel_answers_match_id_round_user_id_pk" PRIMARY KEY("match_id","round","user_id")
);
--> statement-breakpoint
CREATE TABLE "dq"."duel_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"game" text NOT NULL,
	"seed" text NOT NULL,
	"difficulty" integer NOT NULL,
	"rounds" integer NOT NULL,
	"player_a" uuid NOT NULL,
	"player_b" uuid NOT NULL,
	"status" "dq"."duel_status" DEFAULT 'active' NOT NULL,
	"current_round" integer DEFAULT 1 NOT NULL,
	"round_starts_at" timestamp with time zone NOT NULL,
	"round_deadline" timestamp with time zone NOT NULL,
	"score_a" integer DEFAULT 0 NOT NULL,
	"score_b" integer DEFAULT 0 NOT NULL,
	"winner" uuid,
	"rating_delta_a" real,
	"rating_delta_b" real,
	"flags_a" text[] DEFAULT '{}'::text[] NOT NULL,
	"flags_b" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dq"."duel_queue" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"rating" real NOT NULL,
	"enqueued_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dq"."game_answers" (
	"session_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"answer" integer,
	"correct" boolean NOT NULL,
	"time_ms" integer NOT NULL,
	"points" integer NOT NULL,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "game_answers_session_id_round_pk" PRIMARY KEY("session_id","round")
);
--> statement-breakpoint
CREATE TABLE "dq"."game_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"game" text NOT NULL,
	"mode" "dq"."game_mode" NOT NULL,
	"seed" text NOT NULL,
	"difficulty" integer NOT NULL,
	"rounds" integer NOT NULL,
	"current_round" integer DEFAULT 1 NOT NULL,
	"round_issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"score" integer DEFAULT 0 NOT NULL,
	"correct" integer DEFAULT 0 NOT NULL,
	"streak" integer DEFAULT 0 NOT NULL,
	"daily_key" text,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "dq"."gsoc_targets" (
	"user_id" uuid NOT NULL,
	"org_id" integer NOT NULL,
	"prs" integer DEFAULT 0 NOT NULL,
	"merged_prs" integer DEFAULT 0 NOT NULL,
	"issues" integer DEFAULT 0 NOT NULL,
	"reviews" integer DEFAULT 0 NOT NULL,
	"first_pr_at" timestamp with time zone,
	"tracked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gsoc_targets_user_id_org_id_pk" PRIMARY KEY("user_id","org_id")
);
--> statement-breakpoint
CREATE TABLE "dq"."ratings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"rating" real DEFAULT 1500 NOT NULL,
	"rd" real DEFAULT 350 NOT NULL,
	"vol" real DEFAULT 0.06 NOT NULL,
	"games" integer DEFAULT 0 NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dq"."duel_answers" ADD CONSTRAINT "duel_answers_match_id_duel_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "dq"."duel_matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."duel_matches" ADD CONSTRAINT "duel_matches_player_a_users_id_fk" FOREIGN KEY ("player_a") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."duel_matches" ADD CONSTRAINT "duel_matches_player_b_users_id_fk" FOREIGN KEY ("player_b") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."duel_queue" ADD CONSTRAINT "duel_queue_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."game_answers" ADD CONSTRAINT "game_answers_session_id_game_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "dq"."game_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."game_sessions" ADD CONSTRAINT "game_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."gsoc_targets" ADD CONSTRAINT "gsoc_targets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."gsoc_targets" ADD CONSTRAINT "gsoc_targets_org_id_gsoc_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "dq"."gsoc_orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dq"."ratings" ADD CONSTRAINT "ratings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "duel_matches_a_idx" ON "dq"."duel_matches" USING btree ("player_a","status");--> statement-breakpoint
CREATE INDEX "duel_matches_b_idx" ON "dq"."duel_matches" USING btree ("player_b","status");--> statement-breakpoint
CREATE UNIQUE INDEX "game_sessions_daily_uq" ON "dq"."game_sessions" USING btree ("user_id","daily_key") WHERE "dq"."game_sessions"."daily_key" is not null;--> statement-breakpoint
CREATE INDEX "game_sessions_daily_board_idx" ON "dq"."game_sessions" USING btree ("daily_key","score" DESC NULLS LAST) WHERE "dq"."game_sessions"."finished_at" is not null;--> statement-breakpoint
CREATE INDEX "game_sessions_user_idx" ON "dq"."game_sessions" USING btree ("user_id","started_at" DESC NULLS LAST);