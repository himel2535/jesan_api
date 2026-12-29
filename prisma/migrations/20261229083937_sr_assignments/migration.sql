-- Territory, phase 2 (2026-12-29): which salesman (SR) is in charge of an
-- area or a whole territory, with history (assignments end, never deleted).
-- CreateTable
CREATE TABLE "sr_assignments" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "area_id" UUID,
    "territory_id" UUID,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "end_reason" VARCHAR(500),
    "created_by" UUID,
    "ended_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sr_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sr_assignments_business_id_user_id_ends_on_idx" ON "sr_assignments"("business_id", "user_id", "ends_on");

-- CreateIndex
CREATE INDEX "sr_assignments_business_id_area_id_idx" ON "sr_assignments"("business_id", "area_id");

-- CreateIndex
CREATE INDEX "sr_assignments_business_id_territory_id_idx" ON "sr_assignments"("business_id", "territory_id");

-- CreateIndex
CREATE INDEX "sr_assignments_user_id_idx" ON "sr_assignments"("user_id");

-- CreateIndex
CREATE INDEX "sr_assignments_created_by_idx" ON "sr_assignments"("created_by");

-- CreateIndex
CREATE INDEX "sr_assignments_ended_by_idx" ON "sr_assignments"("ended_by");

-- CreateIndex
CREATE UNIQUE INDEX "sr_assignments_business_id_id_key" ON "sr_assignments"("business_id", "id");

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_business_id_area_id_fkey" FOREIGN KEY ("business_id", "area_id") REFERENCES "customer_areas"("business_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_business_id_territory_id_fkey" FOREIGN KEY ("business_id", "territory_id") REFERENCES "territories"("business_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_ended_by_fkey" FOREIGN KEY ("ended_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one of area/territory; an assignment never ends before it starts.
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_target_check"
  CHECK (("area_id" IS NULL) <> ("territory_id" IS NULL));
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_dates_check"
  CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on");
ALTER TABLE "sr_assignments" ADD CONSTRAINT "sr_assignments_end_pair_check"
  CHECK ("ends_on" IS NOT NULL OR ("ended_by" IS NULL AND "end_reason" IS NULL));

-- One SR at a time per area and per territory (the open assignment).
CREATE UNIQUE INDEX "sr_assignments_open_area_key" ON "sr_assignments"("business_id", "area_id")
  WHERE "ends_on" IS NULL AND "area_id" IS NOT NULL;
CREATE UNIQUE INDEX "sr_assignments_open_territory_key" ON "sr_assignments"("business_id", "territory_id")
  WHERE "ends_on" IS NULL AND "territory_id" IS NOT NULL;

-- The SR takes orders, delivers and collects, and sees the dues of their own
-- customers (owner, 2026-12-29; reads stay inside the SR's areas). New
-- businesses get these from the code's default roles; existing businesses
-- whose salesman role is in use get them here, audited like a role change.
-- Only where the permission row exists (it is mirrored at start-up).
WITH granted AS (
  INSERT INTO "role_permissions" ("business_id", "role_id", "permission_key", "permission_owner_only", "created_at")
  SELECT DISTINCT rp."business_id", rp."role_id", p."key", false, now()
  FROM "role_permissions" rp
  JOIN "roles" r ON r."id" = rp."role_id" AND r."key" = 'salesman'
  JOIN "permissions" p ON p."key" IN ('delivery.create', 'collection.create', 'customer.due.view') AND p."owner_only" = false
  ON CONFLICT DO NOTHING
  RETURNING "business_id", "role_id", "permission_key"
)
INSERT INTO "audit_logs" ("id", "business_id", "actor_user_id", "action", "entity_type", "entity_id", "changes", "created_at")
SELECT gen_random_uuid(), g."business_id", NULL, 'role_permissions.updated', 'role', g."role_id"::text,
       jsonb_build_object('role', 'salesman', 'added', jsonb_agg(g."permission_key" ORDER BY g."permission_key"), 'removed', '[]'::jsonb, 'by', 'migration: sr delivers, collects and sees own dues'),
       now()
FROM granted g
GROUP BY g."business_id", g."role_id";
