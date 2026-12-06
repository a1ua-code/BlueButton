CREATE TYPE "public"."penalty_appeal_status" AS ENUM('OPEN', 'ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TABLE "penalty_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"incident_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"message" text NOT NULL,
	"status" "penalty_appeal_status" DEFAULT 'OPEN' NOT NULL,
	"admin_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by_id" uuid
);
--> statement-breakpoint
ALTER TABLE "parties" ALTER COLUMN "title" SET DATA TYPE varchar(20);--> statement-breakpoint
ALTER TABLE "penalty_appeals" ADD CONSTRAINT "penalty_appeals_incident_id_attendance_incidents_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."attendance_incidents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "penalty_appeals" ADD CONSTRAINT "penalty_appeals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "penalty_appeals" ADD CONSTRAINT "penalty_appeals_resolved_by_id_users_id_fk" FOREIGN KEY ("resolved_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "penalty_appeal_one_per_incident" ON "penalty_appeals" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "penalty_appeal_status_idx" ON "penalty_appeals" USING btree ("status","created_at");