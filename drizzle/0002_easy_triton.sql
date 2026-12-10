CREATE TYPE "public"."checklist_status" AS ENUM('present', 'missing', 'needs_review', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."notice_item_type" AS ENUM('period', 'topic', 'document_request', 'deadline');--> statement-breakpoint
CREATE TYPE "public"."notice_status" AS ENUM('pending', 'extracted', 'confirmed', 'failed');--> statement-breakpoint
CREATE TABLE "gap_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"status" "checklist_status" NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gap_template_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"label" text NOT NULL,
	"terms" text[] DEFAULT '{}' NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gap_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"tax_type" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notice_checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"document_id" uuid,
	"chunk_id" uuid,
	"page" integer,
	"status" "checklist_status" DEFAULT 'missing' NOT NULL,
	"assigned_to" uuid,
	"due_date" timestamp with time zone,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notice_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"type" "notice_item_type" NOT NULL,
	"text" text NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"case_id" uuid NOT NULL,
	"title" text NOT NULL,
	"source_type" text DEFAULT 'paste' NOT NULL,
	"document_id" uuid,
	"raw_text" text,
	"status" "notice_status" DEFAULT 'pending' NOT NULL,
	"status_reason" text,
	"deadline" timestamp with time zone,
	"extracted_at" timestamp with time zone,
	"extracted_by" uuid,
	"cover_summary" text,
	"cover_generated_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gap_overrides" ADD CONSTRAINT "gap_overrides_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_overrides" ADD CONSTRAINT "gap_overrides_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_overrides" ADD CONSTRAINT "gap_overrides_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_template_items" ADD CONSTRAINT "gap_template_items_template_id_gap_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."gap_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_templates" ADD CONSTRAINT "gap_templates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_templates" ADD CONSTRAINT "gap_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_item_id_notice_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."notice_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_chunk_id_chunks_id_fk" FOREIGN KEY ("chunk_id") REFERENCES "public"."chunks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_checklist_items" ADD CONSTRAINT "notice_checklist_items_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_items" ADD CONSTRAINT "notice_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notice_items" ADD CONSTRAINT "notice_items_notice_id_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."notices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_case_id_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_extracted_by_users_id_fk" FOREIGN KEY ("extracted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notices" ADD CONSTRAINT "notices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gap_overrides_case_item_unique" ON "gap_overrides" USING btree ("tenant_id","case_id","item_key");--> statement-breakpoint
CREATE INDEX "gap_overrides_case_idx" ON "gap_overrides" USING btree ("case_id");--> statement-breakpoint
CREATE INDEX "gap_template_items_template_idx" ON "gap_template_items" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "gap_templates_tenant_idx" ON "gap_templates" USING btree ("tenant_id","tax_type");--> statement-breakpoint
CREATE UNIQUE INDEX "notice_checklist_item_unique" ON "notice_checklist_items" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "notice_checklist_notice_idx" ON "notice_checklist_items" USING btree ("notice_id");--> statement-breakpoint
CREATE INDEX "notice_checklist_tenant_idx" ON "notice_checklist_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "notice_items_notice_idx" ON "notice_items" USING btree ("notice_id");--> statement-breakpoint
CREATE INDEX "notice_items_tenant_idx" ON "notice_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "notices_tenant_case_idx" ON "notices" USING btree ("tenant_id","case_id");--> statement-breakpoint
CREATE INDEX "notices_tenant_created_idx" ON "notices" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "chunks" DROP COLUMN "embedding";--> statement-breakpoint
ALTER TABLE "chunks" DROP COLUMN "embedding_model";