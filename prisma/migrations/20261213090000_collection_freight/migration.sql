-- AlterTable
ALTER TABLE "collections" ADD COLUMN     "delivery_id" UUID,
ADD COLUMN     "freight_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "collections_business_id_delivery_id_idx" ON "collections"("business_id", "delivery_id");

-- AddForeignKey
ALTER TABLE "collections" ADD CONSTRAINT "collections_business_id_delivery_id_fkey" FOREIGN KEY ("business_id", "delivery_id") REFERENCES "deliveries"("business_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- A freight collection is entirely vehicle fare; an ordinary one carries none.
ALTER TABLE "collections" ADD CONSTRAINT "collections_freight_check"
  CHECK ("freight_amount" = 0 OR "freight_amount" = "amount");
