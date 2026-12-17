import { Injectable } from '@nestjs/common';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { verifyEvidencePackage, type EvidencePackageV1 } from '@elysium/evidence';
import { loadConfig } from '../../config.js';
import { getDb } from '../../db/client.js';
import { evidencePackages, settlementRecords, type EvidencePackageRow } from '../../db/schema.js';
import { ElysiumHttpException } from '../../common/http.js';

@Injectable()
export class EvidenceService {
  async storePackage(competitionId: string, pkg: EvidencePackageV1, summary: Record<string, unknown> = {}): Promise<EvidencePackageRow> {
    const db = getDb();
    const existing = (await db.select().from(evidencePackages).where(eq(evidencePackages.hash, pkg.evidenceHash)).limit(1))[0];
    if (existing) return existing;
    const config = loadConfig();
    const serialized = JSON.stringify(pkg, null, 2);
    const dir = path.join(config.evidenceDir, competitionId);
    await mkdir(dir, { recursive: true });
    const archivePath = path.join(dir, `${pkg.evidenceHash}.json`);
    await writeFile(archivePath, serialized, 'utf8');
    const inserted = await db
      .insert(evidencePackages)
      .values({
        competitionId,
        hash: pkg.evidenceHash,
        merkleRoot: pkg.merkleRoot,
        uri: `${config.appUrl}/evidence/${pkg.evidenceHash}`,
        archivePath,
        sizeBytes: Buffer.byteLength(serialized),
        package: pkg as unknown as Record<string, unknown>,
        summary: { ...summary, evidenceHash: pkg.evidenceHash, merkleRoot: pkg.merkleRoot, schemaVersion: pkg.schemaVersion },
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0]) return inserted[0];
    const raced = (await db.select().from(evidencePackages).where(eq(evidencePackages.hash, pkg.evidenceHash)).limit(1))[0];
    if (!raced) throw new ElysiumHttpException(500, 'INTERNAL_ERROR', 'Evidence package could not be stored');
    return raced;
  }

  async list() {
    const rows = await getDb().select().from(evidencePackages).orderBy(desc(evidencePackages.createdAt)).limit(50);
    return rows.map((row) => ({
      id: row.id,
      competitionId: row.competitionId,
      hash: row.hash,
      merkleRoot: row.merkleRoot,
      uri: row.uri,
      sizeBytes: row.sizeBytes,
      summary: row.summary,
      createdAt: row.createdAt,
    }));
  }

  async getByHash(hash: string) {
    const rows = await getDb().select().from(evidencePackages).where(eq(evidencePackages.hash, hash)).limit(1);
    const row = rows[0];
    if (!row) throw new ElysiumHttpException(404, 'NOT_FOUND', 'Evidence package not found');
    return row;
  }

  async getByCompetition(competitionId: string) {
    const rows = await getDb().select().from(evidencePackages).where(eq(evidencePackages.competitionId, competitionId)).orderBy(desc(evidencePackages.createdAt)).limit(1);
    return rows[0] ?? null;
  }

  verify(raw: unknown, onchain?: { evidenceHash?: string | null; merkleRoot?: string | null }) {
    return verifyEvidencePackage(raw, onchain);
  }

  /**
   * Verify the stored package against its own hash and Merkle root. On-chain matching is performed by the browser
   * verifier (which reads the commitment contract directly), not trusted from this API response.
   */
  async verifyStored(hash: string) {
    const row = await this.getByHash(hash);
    const settlement = (await getDb().select().from(settlementRecords).where(eq(settlementRecords.competitionId, row.competitionId)).limit(1))[0];
    return verifyEvidencePackage(
      row.package,
      settlement ? { evidenceHash: settlement.evidenceHash, merkleRoot: settlement.merkleRoot } : undefined,
    );
  }
}
