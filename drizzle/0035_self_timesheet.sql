CREATE TABLE "staff_time_entry_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"actor_email" text NOT NULL,
	"action" text NOT NULL,
	"entry_id" bigint NOT NULL,
	"work_date" date NOT NULL,
	"before" jsonb,
	"after" jsonb,
	CONSTRAINT "staff_time_entry_log_action_check" CHECK ("staff_time_entry_log"."action" in ('created', 'updated', 'deleted'))
);
--> statement-breakpoint
ALTER TABLE "staff_time_entries" DROP CONSTRAINT "staff_time_entries_source_check";--> statement-breakpoint
CREATE INDEX "staff_time_entry_log_user_idx" ON "staff_time_entry_log" USING btree ("user_id","at");--> statement-breakpoint
ALTER TABLE "staff_time_entries" ADD CONSTRAINT "staff_time_entries_source_check" CHECK ("staff_time_entries"."source" in ('demo', 'sheet', 'api', 'manual', 'self'));--> statement-breakpoint
-- The edit log of the employees' own timesheets (docs/staff.md, "דיווח שעות עצמי") is append-only: no entry
-- is ever changed or deleted, by anyone, including the app. It is kept with the timesheet itself.
CREATE OR REPLACE FUNCTION staff_time_entry_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'staff_time_entry_log entries cannot be changed or deleted' USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS staff_time_entry_log_append_only_rows ON "staff_time_entry_log";
--> statement-breakpoint
CREATE TRIGGER staff_time_entry_log_append_only_rows BEFORE UPDATE OR DELETE ON "staff_time_entry_log" FOR EACH ROW EXECUTE FUNCTION staff_time_entry_log_append_only();
--> statement-breakpoint
DROP TRIGGER IF EXISTS staff_time_entry_log_no_truncate ON "staff_time_entry_log";
--> statement-breakpoint
CREATE TRIGGER staff_time_entry_log_no_truncate BEFORE TRUNCATE ON "staff_time_entry_log" FOR EACH STATEMENT EXECUTE FUNCTION staff_time_entry_log_append_only();
