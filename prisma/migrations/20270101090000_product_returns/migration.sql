-- Product returns (2027-01-01): sales returns (from customers) and purchase
-- returns (to suppliers). A return is always against a specific delivery or
-- purchase; each item is against one of that document's items.
--
-- Sales return: stock comes back, customer's balance goes down (owes less).
-- Purchase return: stock goes out, supplier's balance goes down (we owe less).
-- Neither moves cash directly; refunds flow through collections or payments.

-- ============================================================================
-- 1. Sales returns
-- ============================================================================

CREATE TABLE "sales_returns" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "delivery_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "total_quantity" DECIMAL(14,3) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "sales_return_items" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "sales_return_id" UUID NOT NULL,
    "delivery_item_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "unit_cost" DECIMAL(14,2),
    "cost_amount" DECIMAL(14,2),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sales_return_items_pkey" PRIMARY KEY ("id")
);

-- Indexes for sales_returns
CREATE INDEX "sales_returns_business_id_return_date_id_idx"
  ON "sales_returns"("business_id", "return_date" DESC, "id" DESC);

CREATE INDEX "sales_returns_business_id_customer_id_return_date_idx"
  ON "sales_returns"("business_id", "customer_id", "return_date" DESC);

CREATE INDEX "sales_returns_business_id_delivery_id_idx"
  ON "sales_returns"("business_id", "delivery_id");

CREATE INDEX "sales_returns_business_id_status_return_date_idx"
  ON "sales_returns"("business_id", "status", "return_date" DESC);

CREATE INDEX "sales_returns_created_by_idx" ON "sales_returns"("created_by");
CREATE INDEX "sales_returns_updated_by_idx" ON "sales_returns"("updated_by");
CREATE INDEX "sales_returns_voided_by_idx" ON "sales_returns"("voided_by");

CREATE UNIQUE INDEX "sales_returns_business_id_code_key"
  ON "sales_returns"("business_id", "code");

CREATE UNIQUE INDEX "sales_returns_business_id_id_key"
  ON "sales_returns"("business_id", "id");

-- Indexes for sales_return_items
CREATE INDEX "sales_return_items_business_id_sales_return_id_idx"
  ON "sales_return_items"("business_id", "sales_return_id");

CREATE INDEX "sales_return_items_business_id_delivery_item_id_idx"
  ON "sales_return_items"("business_id", "delivery_item_id");

CREATE INDEX "sales_return_items_business_id_product_id_idx"
  ON "sales_return_items"("business_id", "product_id");

CREATE UNIQUE INDEX "sales_return_items_business_id_id_key"
  ON "sales_return_items"("business_id", "id");

-- Foreign keys for sales_returns
ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_business_id_fkey"
  FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_business_id_delivery_id_fkey"
  FOREIGN KEY ("business_id", "delivery_id") REFERENCES "deliveries"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_business_id_customer_id_fkey"
  FOREIGN KEY ("business_id", "customer_id") REFERENCES "customers"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_updated_by_fkey"
  FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_returns" ADD CONSTRAINT "sales_returns_voided_by_fkey"
  FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foreign keys for sales_return_items
ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_business_id_fkey"
  FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_business_id_sales_return_id_fkey"
  FOREIGN KEY ("business_id", "sales_return_id") REFERENCES "sales_returns"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_business_id_delivery_item_id_fkey"
  FOREIGN KEY ("business_id", "delivery_item_id") REFERENCES "delivery_items"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sales_return_items" ADD CONSTRAINT "sales_return_items_business_id_product_id_fkey"
  FOREIGN KEY ("business_id", "product_id") REFERENCES "products"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK constraints for sales_returns
ALTER TABLE "sales_returns"
  ADD CONSTRAINT "sales_returns_total_quantity_check" CHECK ("total_quantity" > 0);

ALTER TABLE "sales_returns"
  ADD CONSTRAINT "sales_returns_total_amount_check" CHECK ("total_amount" > 0);

ALTER TABLE "sales_returns"
  ADD CONSTRAINT "sales_returns_status_check" CHECK ("status" IN ('active', 'void'));

ALTER TABLE "sales_returns"
  ADD CONSTRAINT "sales_returns_void_check" CHECK (
    ("status" = 'active' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR ("status" = 'void' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL
        AND btrim("void_reason") <> '')
  );

ALTER TABLE "sales_returns"
  ADD CONSTRAINT "sales_returns_note_check"
  CHECK ("note" IS NULL OR btrim("note") <> '');

CREATE UNIQUE INDEX "sales_returns_idempotency_key"
  ON "sales_returns"("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- CHECK constraints for sales_return_items
ALTER TABLE "sales_return_items"
  ADD CONSTRAINT "sales_return_items_quantity_check" CHECK ("quantity" > 0);

ALTER TABLE "sales_return_items"
  ADD CONSTRAINT "sales_return_items_unit_price_check" CHECK ("unit_price" >= 0);

ALTER TABLE "sales_return_items"
  ADD CONSTRAINT "sales_return_items_line_total_check" CHECK ("line_total" >= 0);

ALTER TABLE "sales_return_items"
  ADD CONSTRAINT "sales_return_items_status_check" CHECK ("status" IN ('active', 'void'));


-- ============================================================================
-- 2. Purchase returns
-- ============================================================================

CREATE TABLE "purchase_returns" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "purchase_id" UUID NOT NULL,
    "supplier_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "total_quantity" DECIMAL(14,3) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "note" VARCHAR(500),
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "idempotency_key" VARCHAR(64),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "voided_by" UUID,
    "voided_at" TIMESTAMPTZ(3),
    "void_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "purchase_return_items" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "purchase_return_id" UUID NOT NULL,
    "purchase_item_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "status" VARCHAR(8) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "purchase_return_items_pkey" PRIMARY KEY ("id")
);

-- Indexes for purchase_returns
CREATE INDEX "purchase_returns_business_id_return_date_id_idx"
  ON "purchase_returns"("business_id", "return_date" DESC, "id" DESC);

CREATE INDEX "purchase_returns_business_id_supplier_id_return_date_idx"
  ON "purchase_returns"("business_id", "supplier_id", "return_date" DESC);

CREATE INDEX "purchase_returns_business_id_purchase_id_idx"
  ON "purchase_returns"("business_id", "purchase_id");

CREATE INDEX "purchase_returns_business_id_status_return_date_idx"
  ON "purchase_returns"("business_id", "status", "return_date" DESC);

CREATE INDEX "purchase_returns_created_by_idx" ON "purchase_returns"("created_by");
CREATE INDEX "purchase_returns_updated_by_idx" ON "purchase_returns"("updated_by");
CREATE INDEX "purchase_returns_voided_by_idx" ON "purchase_returns"("voided_by");

CREATE UNIQUE INDEX "purchase_returns_business_id_code_key"
  ON "purchase_returns"("business_id", "code");

CREATE UNIQUE INDEX "purchase_returns_business_id_id_key"
  ON "purchase_returns"("business_id", "id");

-- Indexes for purchase_return_items
CREATE INDEX "purchase_return_items_business_id_purchase_return_id_idx"
  ON "purchase_return_items"("business_id", "purchase_return_id");

CREATE INDEX "purchase_return_items_business_id_purchase_item_id_idx"
  ON "purchase_return_items"("business_id", "purchase_item_id");

CREATE INDEX "purchase_return_items_business_id_product_id_idx"
  ON "purchase_return_items"("business_id", "product_id");

CREATE UNIQUE INDEX "purchase_return_items_business_id_id_key"
  ON "purchase_return_items"("business_id", "id");

-- Foreign keys for purchase_returns
ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_business_id_fkey"
  FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_business_id_purchase_id_fkey"
  FOREIGN KEY ("business_id", "purchase_id") REFERENCES "purchases"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_business_id_supplier_id_fkey"
  FOREIGN KEY ("business_id", "supplier_id") REFERENCES "suppliers"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_created_by_fkey"
  FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_updated_by_fkey"
  FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_voided_by_fkey"
  FOREIGN KEY ("voided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foreign keys for purchase_return_items
ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_business_id_fkey"
  FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_business_id_purchase_return_id_fkey"
  FOREIGN KEY ("business_id", "purchase_return_id") REFERENCES "purchase_returns"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_business_id_purchase_item_id_fkey"
  FOREIGN KEY ("business_id", "purchase_item_id") REFERENCES "purchase_items"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_return_items" ADD CONSTRAINT "purchase_return_items_business_id_product_id_fkey"
  FOREIGN KEY ("business_id", "product_id") REFERENCES "products"("business_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECK constraints for purchase_returns
ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "purchase_returns_total_quantity_check" CHECK ("total_quantity" > 0);

ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "purchase_returns_total_amount_check" CHECK ("total_amount" > 0);

ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "purchase_returns_status_check" CHECK ("status" IN ('active', 'void'));

ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "purchase_returns_void_check" CHECK (
    ("status" = 'active' AND "voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR ("status" = 'void' AND "voided_at" IS NOT NULL AND "voided_by" IS NOT NULL
        AND btrim("void_reason") <> '')
  );

ALTER TABLE "purchase_returns"
  ADD CONSTRAINT "purchase_returns_note_check"
  CHECK ("note" IS NULL OR btrim("note") <> '');

CREATE UNIQUE INDEX "purchase_returns_idempotency_key"
  ON "purchase_returns"("business_id", "created_by", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

-- CHECK constraints for purchase_return_items
ALTER TABLE "purchase_return_items"
  ADD CONSTRAINT "purchase_return_items_quantity_check" CHECK ("quantity" > 0);

ALTER TABLE "purchase_return_items"
  ADD CONSTRAINT "purchase_return_items_unit_price_check" CHECK ("unit_price" >= 0);

ALTER TABLE "purchase_return_items"
  ADD CONSTRAINT "purchase_return_items_line_total_check" CHECK ("line_total" >= 0);

ALTER TABLE "purchase_return_items"
  ADD CONSTRAINT "purchase_return_items_status_check" CHECK ("status" IN ('active', 'void'));


-- ============================================================================
-- 3. Composite unique indexes for FK targets
-- ============================================================================

CREATE UNIQUE INDEX "delivery_items_business_id_id_key"
  ON "delivery_items"("business_id", "id");

CREATE UNIQUE INDEX "purchase_items_business_id_id_key"
  ON "purchase_items"("business_id", "id");


-- ============================================================================
-- 4. Track returned quantities on delivery items and purchase items
-- ============================================================================

ALTER TABLE "delivery_items" ADD COLUMN "returned_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "delivery_items"
  ADD CONSTRAINT "delivery_items_returned_quantity_check"
  CHECK ("returned_quantity" >= 0 AND "returned_quantity" <= "quantity");

ALTER TABLE "purchase_items" ADD COLUMN "returned_quantity" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "purchase_items"
  ADD CONSTRAINT "purchase_items_returned_quantity_check"
  CHECK ("returned_quantity" >= 0 AND "returned_quantity" <= "quantity");


-- ============================================================================
-- 5. Extend CHECK constraints on stock_movements, ledger entries
-- ============================================================================

-- stock_movements.kind: add sales_return, sales_return_void, purchase_return, purchase_return_void
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_kind_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_kind_check" CHECK (
  "kind" IN (
    'purchase', 'purchase_edit', 'purchase_void',
    'adjustment',
    'delivery', 'delivery_edit', 'delivery_void',
    'sales_return', 'sales_return_void',
    'purchase_return', 'purchase_return_void'
  )
);

-- stock_movements.source_check: add sales_return and purchase_return source types
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_source_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_source_check" CHECK (
  ("source_type" = 'purchase' AND "source_id" IS NOT NULL
   AND "kind" IN ('purchase', 'purchase_edit', 'purchase_void'))
  OR ("source_type" = 'delivery' AND "source_id" IS NOT NULL
   AND "kind" IN ('delivery', 'delivery_edit', 'delivery_void'))
  OR ("source_type" = 'adjustment' AND "source_id" IS NULL AND "kind" = 'adjustment')
  OR ("source_type" = 'sales_return' AND "source_id" IS NOT NULL
   AND "kind" IN ('sales_return', 'sales_return_void'))
  OR ("source_type" = 'purchase_return' AND "source_id" IS NOT NULL
   AND "kind" IN ('purchase_return', 'purchase_return_void'))
);

-- stock_movements.reason_check: sales_return and purchase_return need no reason (like purchase/delivery)
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_reason_check";
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reason_check" CHECK (
  "kind" IN ('purchase', 'delivery', 'sales_return', 'purchase_return')
  OR ("reason" IS NOT NULL AND btrim("reason") <> '')
);

-- customer_ledger_entries.kind: add sales_return, sales_return_void
ALTER TABLE "customer_ledger_entries" DROP CONSTRAINT "customer_ledger_entries_kind_check";
ALTER TABLE "customer_ledger_entries" ADD CONSTRAINT "customer_ledger_entries_kind_check" CHECK (
  "kind" IN (
    'delivery', 'delivery_edit', 'delivery_void',
    'collection', 'collection_edit', 'collection_void',
    'sales_return', 'sales_return_void'
  )
);

-- customer_ledger_entries.source_check: add sales_return source type
ALTER TABLE "customer_ledger_entries" DROP CONSTRAINT "customer_ledger_entries_source_check";
ALTER TABLE "customer_ledger_entries" ADD CONSTRAINT "customer_ledger_entries_source_check" CHECK (
  ("source_type" = 'delivery' AND "kind" IN ('delivery', 'delivery_edit', 'delivery_void'))
  OR ("source_type" = 'collection' AND "kind" IN ('collection', 'collection_edit', 'collection_void'))
  OR ("source_type" = 'sales_return' AND "kind" IN ('sales_return', 'sales_return_void'))
);

-- customer_ledger_entries.reason_check: sales_return needs no reason
ALTER TABLE "customer_ledger_entries" DROP CONSTRAINT "customer_ledger_entries_reason_check";
ALTER TABLE "customer_ledger_entries" ADD CONSTRAINT "customer_ledger_entries_reason_check" CHECK (
  "kind" IN ('delivery', 'collection', 'sales_return')
  OR ("reason" IS NOT NULL AND btrim("reason") <> '')
);

-- supplier_ledger_entries.kind: add purchase_return, purchase_return_void
ALTER TABLE "supplier_ledger_entries" DROP CONSTRAINT "supplier_ledger_entries_kind_check";
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_kind_check" CHECK (
  "kind" IN (
    'purchase', 'purchase_edit', 'purchase_void',
    'payment', 'payment_edit', 'payment_void',
    'purchase_return', 'purchase_return_void'
  )
);

-- supplier_ledger_entries.source_check: add purchase_return source type
ALTER TABLE "supplier_ledger_entries" DROP CONSTRAINT "supplier_ledger_entries_source_check";
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_source_check" CHECK (
  ("source_type" = 'purchase' AND "kind" IN ('purchase', 'purchase_edit', 'purchase_void'))
  OR ("source_type" = 'supplier_payment' AND "kind" IN ('payment', 'payment_edit', 'payment_void'))
  OR ("source_type" = 'purchase_return' AND "kind" IN ('purchase_return', 'purchase_return_void'))
);

-- supplier_ledger_entries.reason_check: purchase_return needs no reason
ALTER TABLE "supplier_ledger_entries" DROP CONSTRAINT "supplier_ledger_entries_reason_check";
ALTER TABLE "supplier_ledger_entries" ADD CONSTRAINT "supplier_ledger_entries_reason_check" CHECK (
  "kind" IN ('purchase', 'payment', 'purchase_return')
  OR ("reason" IS NOT NULL AND btrim("reason") <> '')
);
