import { z } from 'zod';
import {
  COMPETITION_KINDS,
  COMPETITION_VISIBILITIES,
  DISPUTE_RULINGS,
  EXTERNAL_CAPITAL_POLICIES,
  SCORING_MODES,
  TOURNAMENT_FORMATS,
  VENUE_DATA_SOURCES,
  FEATURE_FLAGS,
} from './enums.js';
import { SUPPORTED_ASSETS } from './assets.js';

export const AddressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid EVM address');
export const Bytes32Schema = z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid bytes32');
export const IsoDateSchema = z.string().datetime({ offset: true });
export const DecimalStringSchema = z.string().regex(/^-?\d+(\.\d+)?$/, 'Expected decimal string');
export const BaseUnitStringSchema = z.string().regex(/^\d+$/, 'Expected unsigned integer base units');

export const ScoringModeSchema = z.enum(SCORING_MODES);
export const ExternalCapitalPolicySchema = z.enum(EXTERNAL_CAPITAL_POLICIES);
export const VenueDataSourceSchema = z.enum(VENUE_DATA_SOURCES);
export const AssetSymbolSchema = z.enum(SUPPORTED_ASSETS as [string, ...string[]]);

export const PayoutPlacementSchema = z.object({
  place: z.number().int().min(1).max(128),
  bps: z.number().int().min(0).max(10000),
});

export const RulesetV1Schema = z
  .object({
    version: z.literal('ruleset-v1'),
    competitionKind: z.enum(COMPETITION_KINDS),
    scoringMode: ScoringModeSchema,
    scoringVersion: z.literal('scoring-v1'),
    venue: z.literal('HYPERCORE_PERP'),
    accountScope: z.literal('PERP_ONLY'),
    evidenceNetwork: z.enum(['hyperliquid-testnet', 'hyperliquid-mainnet', 'fixture']),
    marketNetwork: z.literal('hyperliquid-mainnet'),
    venueDataSource: VenueDataSourceSchema,
    allowedAssets: z.array(AssetSymbolSchema).min(1).max(5),
    durationSeconds: z.number().int().min(300).max(86_400),
    registrationStartsAt: IsoDateSchema,
    registrationEndsAt: IsoDateSchema,
    startsAt: IsoDateSchema,
    endedAt: IsoDateSchema,
    entryToken: AddressSchema,
    entryAmountBaseUnits: BaseUnitStringSchema,
    leverageCap: z.number().int().min(1).max(20),
    maxDrawdownPct: DecimalStringSchema.nullable(),
    maxPositionNotionalPct: DecimalStringSchema.nullable(),
    externalCapitalPolicy: ExternalCapitalPolicySchema,
    openPositionTreatment: z.literal('MARK_TO_MARKET_AT_FINAL'),
    finalPriceSource: VenueDataSourceSchema,
    maxDataAgeMs: z.number().int().min(5_000).max(600_000),
    snapshotCaptureGraceMs: z.number().int().min(1_000).max(60_000),
    maxSnapshotSkewMs: z.number().int().min(100).max(10_000),
    disputeWindowSeconds: z.number().int().min(60).max(604_800),
    protocolFeeBps: z.number().int().min(0).max(1000),
    payoutSchedule: z.array(PayoutPlacementSchema).min(1),
    disqualificationConditions: z.array(z.string().min(1)).min(1),
    tieBreakOrder: z.array(
      z.enum(['netReturnPct', 'maxDrawdownPct', 'consistency', 'profitFactor', 'finalScoreAchievedAt']),
    ),
  })
  .superRefine((value, ctx) => {
    const placeBps = value.payoutSchedule.reduce((sum, p) => sum + p.bps, 0);
    if (placeBps !== 10000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['payoutSchedule'], message: 'Payout schedule bps must sum to 10000' });
    }
    const start = Date.parse(value.startsAt);
    const regEnd = Date.parse(value.registrationEndsAt);
    const end = Date.parse(value.endedAt);
    if (!(regEnd < start)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['registrationEndsAt'], message: 'Registration must end before start' });
    }
    if (end - start !== value.durationSeconds * 1000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['endedAt'], message: 'endedAt must equal startsAt + durationSeconds' });
    }
  });

export type RulesetV1 = z.infer<typeof RulesetV1Schema>;

export const DuelDraftSchema = z.object({
  title: z.string().trim().min(3).max(90),
  description: z.string().trim().max(500).optional().default(''),
  visibility: z.enum(COMPETITION_VISIBILITIES),
  allowedAssets: z.array(AssetSymbolSchema).min(1).max(3),
  durationSeconds: z.number().int().min(300).max(86_400),
  registrationWindowSeconds: z.number().int().min(30).max(86_400).default(300),
  startsAt: IsoDateSchema,
  entryAmountBaseUnits: BaseUnitStringSchema.refine((v) => BigInt(v) > 0n, 'Entry must be positive'),
  scoringMode: ScoringModeSchema,
  leverageCap: z.number().int().min(1).max(20).default(5),
  maxDrawdownPct: DecimalStringSchema.nullable().default('20'),
  maxPositionNotionalPct: DecimalStringSchema.nullable().default('100'),
  externalCapitalPolicy: ExternalCapitalPolicySchema.default('DISQUALIFY'),
  disputeWindowSeconds: z.number().int().min(60).max(604_800).default(600),
  protocolFeeBps: z.number().int().min(0).max(1000).default(500),
});
export type DuelDraftInput = z.infer<typeof DuelDraftSchema>;

export const DuelPublishSchema = z.object({
  clientRef: Bytes32Schema,
});

export const ProfileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(40).optional(),
  bio: z.string().trim().max(280).optional(),
  region: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  showPositions: z.boolean().optional(),
  showTrades: z.boolean().optional(),
  showPnl: z.boolean().optional(),
});
export type ProfileUpdateInput = z.infer<typeof ProfileUpdateSchema>;

export const EmailUpdateSchema = z.object({
  email: z.email().max(320),
});
export type EmailUpdateInput = z.infer<typeof EmailUpdateSchema>;

export const EmailVerifySchema = z.object({
  token: z.string().min(16).max(2048),
});
export type EmailVerifyInput = z.infer<typeof EmailVerifySchema>;

export const EmailPreferencesSchema = z.object({
  notificationsEnabled: z.boolean(),
});
export type EmailPreferencesInput = z.infer<typeof EmailPreferencesSchema>;

export const EligibilityAcceptSchema = z.object({
  ageConfirmed: z.literal(true),
  country: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/, 'Use a 2-letter country code'),
});
export type EligibilityAcceptInput = z.infer<typeof EligibilityAcceptSchema>;

export const SelfExclusionSchema = z.object({
  until: IsoDateSchema.nullable(),
});

export const AccountVerifySchema = z.object({
  address: AddressSchema,
  message: z.string().min(20),
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/),
});
export type AccountVerifyInput = z.infer<typeof AccountVerifySchema>;

export const TournamentCreateSchema = z.object({
  title: z.string().trim().min(3).max(90),
  description: z.string().trim().max(600).optional().default(''),
  format: z.enum(TOURNAMENT_FORMATS),
  maxParticipants: z.number().int().min(4).max(64),
  startsAt: IsoDateSchema,
  registrationEndsAt: IsoDateSchema,
  entryAmountBaseUnits: BaseUnitStringSchema.refine((v) => BigInt(v) >= 0n),
  allowedAssets: z.array(AssetSymbolSchema).min(1).max(3),
  durationSeconds: z.number().int().min(300).max(86_400),
  leverageCap: z.number().int().min(1).max(20).default(5),
  scoringMode: ScoringModeSchema,
  visibility: z.enum(COMPETITION_VISIBILITIES).default('PUBLIC'),
  placementSchedule: z
    .array(PayoutPlacementSchema)
    .min(1)
    .refine((items) => items.reduce((s, i) => s + i.bps, 0) === 10000, 'Placement bps must sum to 10000'),
});
export type TournamentCreateInput = z.infer<typeof TournamentCreateSchema>;

export const TournamentRegisterConfirmSchema = z.object({
  txHash: Bytes32Schema,
});
export type TournamentRegisterConfirmInput = z.infer<typeof TournamentRegisterConfirmSchema>;

export const TournamentFinalizeSchema = z.object({
  placements: z
    .array(z.object({ participantId: z.uuid(), place: z.number().int().min(1).max(64) }))
    .min(1)
    .max(16),
});
export type TournamentFinalizeInput = z.infer<typeof TournamentFinalizeSchema>;

export const SpectatorMessageSchema = z.object({
  body: z.string().trim().min(1).max(280),
});

export const DisputeOpenSchema = z.object({
  reasonHash: Bytes32Schema,
  evidenceHash: Bytes32Schema,
});

export const DisputeResolveSchema = z.object({
  ruling: z.enum(DISPUTE_RULINGS),
  resolutionHash: Bytes32Schema,
  rationale: z.string().trim().min(5).max(1000),
});

export const AdminRoleUpdateSchema = z.object({
  role: z.enum(['USER', 'ORGANIZER', 'MODERATOR', 'ADMIN', 'TREASURER']),
  action: z.enum(['GRANT', 'REVOKE']),
});

export const FeatureFlagUpdateSchema = z.object({
  key: z.enum(FEATURE_FLAGS),
  enabled: z.boolean(),
});

export const AlertDecisionSchema = z.object({
  state: z.enum(['REVIEWED', 'DISMISSED', 'CONFIRMED']),
  rationale: z.string().trim().min(3).max(1000),
});

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().optional(),
});
