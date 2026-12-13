-- Administrator qo'shadigan lid statuslari («Настройки → Статусы»).
-- Expand-only: yangi jadval va leads.custom_status_id ustuni qo'shiladi; mavjud lidlar va ularning statuslari o'zgarmaydi.
-- Qo'shimcha status «ochiq» lid uchun yorliq: lid bosqichi CONTACTED («В работе») bo'lib qoladi, shuning uchun
-- dashboard, savdo va hisobotlar mantig'i o'zgarmaydi. Status o'chirilmaydi, faqat arxivlanadi (tarix saqlanadi).
CREATE TABLE "lead_statuses" (
  "id" UUID NOT NULL,
  "company_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "color" TEXT NOT NULL DEFAULT 'blue',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'active',
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "lead_statuses_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "lead_statuses_company_id_id_key" ON "lead_statuses"("company_id", "id");
CREATE INDEX "lead_statuses_company_id_status_idx" ON "lead_statuses"("company_id", "status");
-- Nomi kompaniya ichida katta-kichik harfga qaramay noyob (Prisma ifodali indeksni ifodalay olmaydi).
CREATE UNIQUE INDEX lead_statuses_company_name_ci_key ON lead_statuses (company_id, lower(name));
ALTER TABLE lead_statuses ADD CONSTRAINT lead_statuses_company_fk FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE RESTRICT;
ALTER TABLE lead_statuses ADD CONSTRAINT lead_statuses_status_valid CHECK (status IN ('active', 'archived'));
ALTER TABLE lead_statuses ADD CONSTRAINT lead_statuses_color_valid CHECK (color IN ('green', 'blue', 'teal', 'purple', 'pink', 'orange', 'red', 'gray'));

ALTER TABLE "leads" ADD COLUMN "custom_status_id" UUID;
CREATE INDEX "leads_company_id_custom_status_id_idx" ON "leads"("company_id", "custom_status_id");
ALTER TABLE leads ADD CONSTRAINT leads_custom_status_fk FOREIGN KEY (company_id, custom_status_id) REFERENCES lead_statuses(company_id, id);
