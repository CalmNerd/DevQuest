CREATE TABLE "dq"."profile_stat_history" (
	"user_id" uuid NOT NULL,
	"date" date NOT NULL,
	"followers" integer DEFAULT 0 NOT NULL,
	"stars" integer DEFAULT 0 NOT NULL,
	"repos" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "profile_stat_history_user_id_date_pk" PRIMARY KEY("user_id","date")
);
--> statement-breakpoint
ALTER TABLE "dq"."profile_stat_history" ADD CONSTRAINT "profile_stat_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "dq"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_stat_history_date_idx" ON "dq"."profile_stat_history" USING btree ("date");--> statement-breakpoint
INSERT INTO "dq"."profile_stat_history" ("user_id", "date", "followers", "stars", "repos")
SELECT "user_id", ("synced_at" AT TIME ZONE 'UTC')::date, "followers", "stars", "repos" FROM "dq"."profile_snapshots"
ON CONFLICT DO NOTHING;
