ALTER TABLE "seasons" ADD COLUMN "onchain_id" numeric(78, 0);--> statement-breakpoint
CREATE UNIQUE INDEX "seasons_onchain_id_unique" ON "seasons" USING btree ("onchain_id");