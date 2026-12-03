CREATE TABLE "sla_notifications" (
	"ticket_id" integer NOT NULL,
	"sla_cycle" integer NOT NULL,
	"recipients" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sla_notifications_ticket_id_sla_cycle_pk" PRIMARY KEY("ticket_id","sla_cycle")
);
--> statement-breakpoint
ALTER TABLE "sla_notifications" ADD CONSTRAINT "sla_notifications_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE restrict ON UPDATE no action;