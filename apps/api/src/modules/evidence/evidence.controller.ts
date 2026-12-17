import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { EvidenceService } from './evidence.service.js';

@Controller('evidence')
export class EvidenceController {
  constructor(private readonly evidence: EvidenceService) {}

  @Get()
  async list() {
    return { data: await this.evidence.list() };
  }

  @Post('verify')
  async verify(@Body() body: { package?: unknown; onchain?: { evidenceHash?: string | null; merkleRoot?: string | null } }) {
    return { data: this.evidence.verify(body?.package, body?.onchain) };
  }

  @Get(':hash')
  async get(@Param('hash') hash: string) {
    const row = await this.evidence.getByHash(hash);
    return {
      data: {
        id: row.id,
        competitionId: row.competitionId,
        hash: row.hash,
        merkleRoot: row.merkleRoot,
        uri: row.uri,
        sizeBytes: row.sizeBytes,
        package: row.package,
        createdAt: row.createdAt,
      },
    };
  }

  @Get(':hash/verify')
  async verifyStored(@Param('hash') hash: string) {
    return { data: await this.evidence.verifyStored(hash) };
  }
}
