CREATE TABLE "candidate_source" (
	"contact_id" varchar(18) PRIMARY KEY NOT NULL,
	"event_name" text NOT NULL,
	"minute" timestamp with time zone NOT NULL,
	"delta_seconds" integer NOT NULL,
	"source" text NOT NULL,
	"medium" text NOT NULL,
	"campaign" text NOT NULL,
	"channel_group" text NOT NULL,
	"device_category" text NOT NULL,
	"ambiguous" boolean NOT NULL,
	"matched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ga_signup_minute" (
	"minute" timestamp with time zone NOT NULL,
	"event_name" text NOT NULL,
	"source" text NOT NULL,
	"medium" text NOT NULL,
	"campaign" text NOT NULL,
	"channel_group" text NOT NULL,
	"device_category" text NOT NULL,
	"event_count" integer NOT NULL,
	CONSTRAINT "ga_signup_minute_pk" PRIMARY KEY("minute","event_name","source","medium","campaign","channel_group","device_category")
);
--> statement-breakpoint
CREATE INDEX "candidate_source_channel_idx" ON "candidate_source" USING btree ("channel_group");