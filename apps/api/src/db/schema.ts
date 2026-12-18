import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const now = () => timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();
const updated = () => timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

// ── Identity ────────────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    handle: text('handle').notNull(),
    displayName: text('display_name').notNull(),
    bio: text('bio').notNull().default(''),
    region: text('region'),
    email: text('email'),
    emailVerifiedAt: ts('email_verified_at'),
    emailNotifications: boolean('email_notifications').notNull().default(true),
    ageConfirmedAt: ts('age_confirmed_at'),
    selfExcludedUntil: ts('self_excluded_until'),
    suspendedAt: ts('suspended_at'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('users_handle_unique').on(t.handle), uniqueIndex('users_email_unique').on(t.email)],
);

export const wallets = pgTable(
  'wallets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    address: text('address').notNull(),
    chainId: integer('chain_id').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    verifiedAt: ts('verified_at').notNull().defaultNow(),
    createdAt: now(),
  },
  (t) => [uniqueIndex('wallets_address_chain_unique').on(t.address, t.chainId), index('wallets_user_idx').on(t.userId)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    csrfTokenHash: text('csrf_token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    expiresAt: ts('expires_at').notNull(),
    revokedAt: ts('revoked_at'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('sessions_token_hash_unique').on(t.tokenHash), index('sessions_user_idx').on(t.userId)],
);

export const roles = pgTable(
  'roles',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    grantedBy: uuid('granted_by'),
    createdAt: now(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

export const traderProfiles = pgTable('trader_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  rating: numeric('rating', { precision: 10, scale: 2 }).notNull().default('1200'),
  division: text('division').notNull().default('Bronze'),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  tournamentsPlayed: integer('tournaments_played').notNull().default(0),
  showPositions: boolean('show_positions').notNull().default(false),
  showTrades: boolean('show_trades').notNull().default(false),
  showPnl: boolean('show_pnl').notNull().default(false),
  publicFields: jsonb('public_fields').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: now(),
  updatedAt: updated(),
});

export const authNonces = pgTable(
  'auth_nonces',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    address: text('address').notNull(),
    chainId: integer('chain_id').notNull(),
    nonce: text('nonce').notNull(),
    purpose: text('purpose').notNull().default('LOGIN'),
    expiresAt: ts('expires_at').notNull(),
    usedAt: ts('used_at'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('auth_nonces_nonce_unique').on(t.nonce), index('auth_nonces_address_idx').on(t.address)],
);

// ── Accounts & providers ────────────────────────────────────────────────────

export const connectedAccounts = pgTable(
  'connected_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    network: text('network').notNull(),
    accountRef: text('account_ref').notNull(),
    displayLabel: text('display_label').notNull().default(''),
    status: text('status').notNull().default('VERIFIED'),
    ownershipVerifiedAt: ts('ownership_verified_at'),
    lastHealthAt: ts('last_health_at'),
    dataFreshnessAt: ts('data_freshness_at'),
    lastSnapshot: jsonb('last_snapshot').$type<Record<string, unknown>>().notNull().default({}),
    revokedAt: ts('revoked_at'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex('connected_accounts_user_provider_unique').on(t.userId, t.provider, t.network, t.accountRef),
    uniqueIndex('connected_accounts_ref_unique').on(t.provider, t.network, t.accountRef),
    index('connected_accounts_user_idx').on(t.userId),
  ],
);

export const accountPermissions = pgTable(
  'account_permissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    connectedAccountId: uuid('connected_account_id').notNull().references(() => connectedAccounts.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    grantedAt: now(),
  },
  (t) => [uniqueIndex('account_permissions_unique').on(t.connectedAccountId, t.scope)],
);

export const accountVerifications = pgTable('account_verifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  connectedAccountId: uuid('connected_account_id').notNull().references(() => connectedAccounts.id, { onDelete: 'cascade' }),
  method: text('method').notNull(),
  challengeHash: text('challenge_hash').notNull(),
  signatureHash: text('signature_hash'),
  verifiedAt: ts('verified_at').notNull().defaultNow(),
  expiresAt: ts('expires_at'),
  createdAt: now(),
});

export const providerConnections = pgTable('provider_connections', {
  id: uuid('id').primaryKey().defaultRandom(),
  provider: text('provider').notNull(),
  capability: text('capability').notNull(),
  status: text('status').notNull(),
  endpoint: text('endpoint'),
  lastSuccessAt: ts('last_success_at'),
  lastErrorAt: ts('last_error_at'),
  lastError: text('last_error'),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  checkedAt: ts('checked_at').notNull().defaultNow(),
});

export const integrationHealth = pgTable(
  'integration_health',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    capability: text('capability').notNull(),
    status: text('status').notNull(),
    latencyMs: integer('latency_ms'),
    reason: text('reason'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    checkedAt: ts('checked_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('integration_health_provider_capability_unique').on(t.provider, t.capability), index('integration_health_status_idx').on(t.status)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorUserId: uuid('actor_user_id'),
    actorWallet: text('actor_wallet'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    before: jsonb('before').$type<Record<string, unknown> | null>(),
    after: jsonb('after').$type<Record<string, unknown> | null>(),
    rationale: text('rationale'),
    ip: text('ip'),
    correlationId: text('correlation_id'),
    createdAt: now(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt), index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);

// ── Competitions ────────────────────────────────────────────────────────────

export const competitionRulesets = pgTable(
  'competition_rulesets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    version: text('version').notNull().default('ruleset-v1'),
    hash: text('hash').notNull(),
    canonicalJson: jsonb('canonical_json').$type<Record<string, unknown>>().notNull(),
    scoringVersion: text('scoring_version').notNull().default('scoring-v1'),
    lockedAt: ts('locked_at'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('competition_rulesets_hash_unique').on(t.hash)],
);

export const competitions = pgTable(
  'competitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientRef: text('client_ref').notNull(),
    onchainId: numeric('onchain_id', { precision: 78, scale: 0 }),
    kind: text('kind').notNull().default('DUEL'),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility').notNull().default('PUBLIC'),
    organizerId: uuid('organizer_id').notNull().references(() => users.id),
    rulesetId: uuid('ruleset_id').notNull().references(() => competitionRulesets.id),
    rulesetHash: text('ruleset_hash').notNull(),
    status: text('status').notNull().default('DRAFT'),
    pausedFromState: text('paused_from_state'),
    startsAt: ts('starts_at').notNull(),
    endedAt: ts('ended_at').notNull(),
    registrationStartsAt: ts('registration_starts_at').notNull(),
    registrationEndsAt: ts('registration_ends_at').notNull(),
    entryToken: text('entry_token').notNull(),
    tokenSymbol: text('token_symbol').notNull().default('tUSDC'),
    tokenDecimals: integer('token_decimals').notNull().default(6),
    entryAmountBaseUnits: numeric('entry_amount_base_units', { precision: 38, scale: 0 }).notNull(),
    scoringMode: text('scoring_mode').notNull().default('PURE_PNL'),
    allowedAssets: jsonb('allowed_assets').$type<string[]>().notNull().default([]),
    maxParticipants: integer('max_participants').notNull().default(2),
    protocolFeeBps: integer('protocol_fee_bps').notNull().default(500),
    payoutSchedule: jsonb('payout_schedule').$type<Array<{ place: number; bps: number }>>().notNull().default([{ place: 1, bps: 10000 }]),
    disputeWindowSeconds: integer('dispute_window_seconds').notNull().default(600),
    onchainStatus: text('onchain_status'),
    publishTxHash: text('publish_tx_hash'),
    publishBlockNumber: integer('publish_block_number'),
    isDemo: boolean('is_demo').notNull().default(false),
    tournamentId: uuid('tournament_id'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex('competitions_client_ref_unique').on(t.clientRef),
    uniqueIndex('competitions_chain_onchain_unique').on(t.onchainId),
    index('competitions_status_starts_idx').on(t.status, t.startsAt),
    index('competitions_organizer_idx').on(t.organizerId),
    index('competitions_demo_idx').on(t.isDemo),
  ],
);

export const competitionParticipants = pgTable(
  'competition_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id),
    connectedAccountId: uuid('connected_account_id').references(() => connectedAccounts.id),
    handle: text('handle').notNull(),
    walletAddress: text('wallet_address').notNull(),
    accountRef: text('account_ref'),
    provider: text('provider').notNull().default('HYPERCORE'),
    network: text('network').notNull().default('fixture'),
    slot: integer('slot').notNull().default(0),
    status: text('status').notNull().default('REGISTERED'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    txHash: text('tx_hash'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('competition_participants_comp_user_unique').on(t.competitionId, t.userId), index('competition_participants_comp_idx').on(t.competitionId)],
);

export const competitionEntries = pgTable(
  'competition_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    amountBaseUnits: numeric('amount_base_units', { precision: 38, scale: 0 }).notNull(),
    token: text('token').notNull(),
    status: text('status').notNull().default('LOCKED'),
    txHash: text('tx_hash'),
    lockedAt: ts('locked_at').notNull().defaultNow(),
    createdAt: now(),
  },
  (t) => [uniqueIndex('competition_entries_participant_unique').on(t.participantId)],
);

export const equitySnapshots = pgTable(
  'equity_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    equityUsd: numeric('equity_usd', { precision: 38, scale: 12 }).notNull(),
    positions: jsonb('positions').$type<Array<Record<string, unknown>>>().notNull().default([]),
    source: text('source').notNull(),
    sourceTimestamp: ts('source_timestamp').notNull(),
    capturedAt: ts('captured_at').notNull(),
    freshnessMs: integer('freshness_ms').notNull(),
    sourceBlock: text('source_block'),
    createdAt: now(),
  },
  (t) => [
    uniqueIndex('equity_snapshots_unique').on(t.competitionId, t.participantId, t.kind, t.capturedAt),
    index('equity_snapshots_comp_idx').on(t.competitionId, t.participantId, t.sourceTimestamp),
  ],
);

export const tradingEvents = pgTable(
  'trading_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    eventType: text('event_type').notNull().default('FILL'),
    sourceTimestamp: ts('source_timestamp').notNull(),
    ingestedAt: ts('ingested_at').notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    normalized: jsonb('normalized').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: now(),
  },
  (t) => [uniqueIndex('trading_events_provider_event_unique').on(t.provider, t.providerEventId), index('trading_events_comp_idx').on(t.competitionId, t.participantId, t.sourceTimestamp)],
);

export const positionSnapshots = pgTable('position_snapshots', {
  id: uuid('id').primaryKey().defaultRandom(),
  competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
  participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
  asset: text('asset').notNull(),
  size: numeric('size', { precision: 38, scale: 12 }).notNull(),
  notionalUsd: numeric('notional_usd', { precision: 38, scale: 12 }).notNull(),
  entryPx: numeric('entry_px', { precision: 38, scale: 12 }),
  unrealizedPnlUsd: numeric('unrealized_pnl_usd', { precision: 38, scale: 12 }).notNull().default('0'),
  leverage: numeric('leverage', { precision: 18, scale: 6 }),
  liquidationPx: numeric('liquidation_px', { precision: 38, scale: 12 }),
  snapshotId: uuid('snapshot_id').references(() => equitySnapshots.id, { onDelete: 'cascade' }),
  sourceTimestamp: ts('source_timestamp').notNull(),
  createdAt: now(),
});

export const fundingEvents = pgTable(
  'funding_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    asset: text('asset').notNull(),
    amountUsd: numeric('amount_usd', { precision: 38, scale: 12 }).notNull(),
    sourceTimestamp: ts('source_timestamp').notNull(),
    ingestedAt: ts('ingested_at').notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [uniqueIndex('funding_events_provider_event_unique').on(t.provider, t.providerEventId)],
);

export const marketSnapshots = pgTable(
  'market_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    asset: text('asset').notNull(),
    venue: text('venue').notNull(),
    network: text('network').notNull(),
    source: text('source').notNull(),
    sourceTimestamp: ts('source_timestamp'),
    capturedAt: ts('captured_at').notNull().defaultNow(),
    freshnessMs: integer('freshness_ms').notNull().default(0),
    blockNumber: text('block_number'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    correlationId: text('correlation_id'),
    createdAt: now(),
  },
  (t) => [index('market_snapshots_asset_idx').on(t.asset, t.capturedAt)],
);

export const marketEligibilityEvaluations = pgTable(
  'market_eligibility_evaluations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    asset: text('asset').notNull(),
    decision: text('decision').notNull(),
    reasons: jsonb('reasons').$type<string[]>().notNull().default([]),
    durationSeconds: integer('duration_seconds').notNull(),
    stakeBaseUnits: numeric('stake_base_units', { precision: 38, scale: 0 }).notNull(),
    coingecko: jsonb('coingecko').$type<Record<string, unknown>>().notNull(),
    referenceBook: jsonb('reference_book').$type<Record<string, unknown>>().notNull(),
    venueBook: jsonb('venue_book').$type<Record<string, unknown>>().notNull(),
    venueDeviationPct: numeric('venue_deviation_pct', { precision: 18, scale: 8 }),
    evaluatedAt: ts('evaluated_at').notNull(),
    correlationId: text('correlation_id').notNull(),
    createdAt: now(),
  },
  (t) => [index('market_eligibility_asset_evaluated_idx').on(t.asset, t.evaluatedAt)],
);

export const performanceResults = pgTable(
  'performance_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').notNull().references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    scoringVersion: text('scoring_version').notNull().default('scoring-v1'),
    status: text('status').notNull(),
    rank: integer('rank'),
    tied: boolean('tied').notNull().default(false),
    primaryMetric: text('primary_metric'),
    primaryMetricValue: numeric('primary_metric_value', { precision: 38, scale: 20 }),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull(),
    reasons: jsonb('reasons').$type<string[]>().notNull().default([]),
    evidenceHash: text('evidence_hash'),
    computedAt: ts('computed_at').notNull().defaultNow(),
    createdAt: now(),
  },
  (t) => [uniqueIndex('performance_results_unique').on(t.competitionId, t.participantId, t.scoringVersion)],
);

export const integrityAlerts = pgTable(
  'integrity_alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    participantId: uuid('participant_id').references(() => competitionParticipants.id, { onDelete: 'cascade' }),
    rule: text('rule').notNull(),
    severity: text('severity').notNull().default('HIGH'),
    blocking: boolean('blocking').notNull().default(false),
    disqualifying: boolean('disqualifying').notNull().default(false),
    state: text('state').notNull().default('OPEN'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    evidenceRefs: jsonb('evidence_refs').$type<string[]>().notNull().default([]),
    rationale: text('rationale'),
    resolvedBy: uuid('resolved_by'),
    resolvedAt: ts('resolved_at'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [index('integrity_alerts_comp_state_idx').on(t.competitionId, t.state), index('integrity_alerts_blocking_idx').on(t.blocking)],
);

export const evidencePackages = pgTable(
  'evidence_packages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    merkleRoot: text('merkle_root').notNull(),
    uri: text('uri').notNull(),
    archivePath: text('archive_path'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    package: jsonb('package').$type<Record<string, unknown>>().notNull(),
    summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: now(),
  },
  (t) => [uniqueIndex('evidence_packages_hash_unique').on(t.hash), index('evidence_packages_comp_idx').on(t.competitionId)],
);

export const evidenceCommitments = pgTable('evidence_commitments', {
  id: uuid('id').primaryKey().defaultRandom(),
  competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
  evidencePackageId: uuid('evidence_package_id').references(() => evidencePackages.id),
  evidenceHash: text('evidence_hash').notNull(),
  merkleRoot: text('merkle_root').notNull(),
  txHash: text('tx_hash'),
  blockNumber: integer('block_number'),
  contractAddress: text('contract_address'),
  status: text('status').notNull().default('PENDING'),
  committedAt: ts('committed_at'),
  createdAt: now(),
});

export const settlementRecords = pgTable(
  'settlement_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().unique().references(() => competitions.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('PENDING'),
    evidencePackageId: uuid('evidence_package_id').references(() => evidencePackages.id),
    evidenceHash: text('evidence_hash'),
    merkleRoot: text('merkle_root'),
    resultHash: text('result_hash'),
    payoutSchedule: jsonb('payout_schedule').$type<Record<string, unknown>>().notNull().default({}),
    blockers: jsonb('blockers').$type<string[]>().notNull().default([]),
    protocolFeeBaseUnits: numeric('protocol_fee_base_units', { precision: 38, scale: 0 }),
    totalPoolBaseUnits: numeric('total_pool_base_units', { precision: 38, scale: 0 }),
    proposeTxHash: text('propose_tx_hash'),
    proposeBlockNumber: integer('propose_block_number'),
    finalizeTxHash: text('finalize_tx_hash'),
    finalizeBlockNumber: integer('finalize_block_number'),
    disputeEndsAt: ts('dispute_ends_at'),
    proposedAt: ts('proposed_at'),
    finalizedAt: ts('finalized_at'),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastError: text('last_error'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [index('settlement_records_status_idx').on(t.status)],
);

export const escrowTransactions = pgTable(
  'escrow_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    userId: uuid('user_id'),
    walletAddress: text('wallet_address'),
    amountBaseUnits: numeric('amount_base_units', { precision: 38, scale: 0 }).notNull(),
    token: text('token').notNull(),
    txHash: text('tx_hash'),
    blockNumber: integer('block_number'),
    status: text('status').notNull().default('PENDING'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('escrow_transactions_idempotency_unique').on(t.idempotencyKey)],
);

export const rewards = pgTable(
  'rewards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    participantId: uuid('participant_id'),
    kind: text('kind').notNull().default('PRIZE'),
    amountBaseUnits: numeric('amount_base_units', { precision: 38, scale: 0 }).notNull(),
    token: text('token').notNull(),
    status: text('status').notNull().default('PENDING_DISPUTE'),
    claimTxHash: text('claim_tx_hash'),
    claimBlockNumber: integer('claim_block_number'),
    claimedAt: ts('claimed_at'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('rewards_comp_user_kind_unique').on(t.competitionId, t.userId, t.kind), index('rewards_user_status_idx').on(t.userId, t.status)],
);

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    onchainDisputeId: numeric('onchain_dispute_id', { precision: 78, scale: 0 }),
    openedBy: uuid('opened_by').notNull(),
    reasonHash: text('reason_hash').notNull(),
    evidenceHash: text('evidence_hash').notNull(),
    bondAmountBaseUnits: numeric('bond_amount_base_units', { precision: 38, scale: 0 }).notNull(),
    status: text('status').notNull().default('OPEN'),
    ruling: text('ruling'),
    resolutionHash: text('resolution_hash'),
    rationale: text('rationale'),
    resolvedBy: uuid('resolved_by'),
    resolvedAt: ts('resolved_at'),
    txHash: text('tx_hash'),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [index('disputes_comp_status_idx').on(t.competitionId, t.status)],
);

// ── Tournaments, squads, social ─────────────────────────────────────────────

export const tournaments = pgTable(
  'tournaments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    onchainId: numeric('onchain_id', { precision: 78, scale: 0 }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    organizerId: uuid('organizer_id').notNull().references(() => users.id),
    format: text('format').notNull(),
    status: text('status').notNull().default('DRAFT'),
    visibility: text('visibility').notNull().default('PUBLIC'),
    maxParticipants: integer('max_participants').notNull(),
    startsAt: ts('starts_at').notNull(),
    registrationEndsAt: ts('registration_ends_at').notNull(),
    endedAt: ts('ended_at'),
    entryAmountBaseUnits: numeric('entry_amount_base_units', { precision: 38, scale: 0 }).notNull().default('0'),
    entryToken: text('entry_token'),
    escrowId: numeric('escrow_id', { precision: 78, scale: 0 }),
    allowedAssets: jsonb('allowed_assets').$type<string[]>().notNull().default([]),
    durationSeconds: integer('duration_seconds').notNull(),
    leverageCap: integer('leverage_cap').notNull().default(5),
    scoringMode: text('scoring_mode').notNull().default('PURE_PNL'),
    placementSchedule: jsonb('placement_schedule').$type<Array<{ place: number; bps: number }>>().notNull().default([]),
    rulesetId: uuid('ruleset_id').references(() => competitionRulesets.id),
    bracket: jsonb('bracket').$type<Record<string, unknown> | null>(),
    bracketHash: text('bracket_hash'),
    currentStage: text('current_stage'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [index('tournaments_status_starts_idx').on(t.status, t.startsAt), index('tournaments_organizer_idx').on(t.organizerId)],
);

export const tournamentParticipants = pgTable(
  'tournament_participants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tournamentId: uuid('tournament_id').notNull().references(() => tournaments.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id),
    handle: text('handle').notNull(),
    rating: numeric('rating', { precision: 10, scale: 2 }).notNull().default('1200'),
    region: text('region'),
    seed: integer('seed'),
    status: text('status').notNull().default('REGISTERED'),
    groupName: text('group_name'),
    entryTxHash: text('entry_tx_hash'),
    entryWallet: text('entry_wallet'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
    createdAt: now(),
  },
  (t) => [uniqueIndex('tournament_participants_unique').on(t.tournamentId, t.userId)],
);

export const tournamentPayouts = pgTable(
  'tournament_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tournamentId: uuid('tournament_id').notNull().references(() => tournaments.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    userId: uuid('user_id').references(() => users.id),
    place: integer('place'),
    amountBaseUnits: numeric('amount_base_units', { precision: 38, scale: 0 }).notNull(),
    txHash: text('tx_hash').notNull(),
    createdAt: now(),
  },
  (t) => [index('tournament_payouts_tournament_idx').on(t.tournamentId)],
);

export const tournamentRounds = pgTable('tournament_rounds', {
  id: uuid('id').primaryKey().defaultRandom(),
  tournamentId: uuid('tournament_id').notNull().references(() => tournaments.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  roundNumber: integer('round_number').notNull(),
  name: text('name').notNull(),
  status: text('status').notNull().default('PENDING'),
  createdAt: now(),
});

export const tournamentMatches = pgTable(
  'tournament_matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tournamentId: uuid('tournament_id').notNull().references(() => tournaments.id, { onDelete: 'cascade' }),
    roundId: uuid('round_id').references(() => tournamentRounds.id, { onDelete: 'cascade' }),
    bracketMatchId: text('bracket_match_id').notNull(),
    stage: text('stage').notNull(),
    round: integer('round').notNull(),
    slot: integer('slot').notNull(),
    competitionId: uuid('competition_id').references(() => competitions.id),
    participantAId: uuid('participant_a_id'),
    participantBId: uuid('participant_b_id'),
    winnerParticipantId: uuid('winner_participant_id'),
    status: text('status').notNull().default('PENDING'),
    bestOf: integer('best_of').notNull().default(1),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('tournament_matches_bracket_unique').on(t.tournamentId, t.bracketMatchId)],
);

export const tournamentBrackets = pgTable('tournament_brackets', {
  id: uuid('id').primaryKey().defaultRandom(),
  tournamentId: uuid('tournament_id').notNull().references(() => tournaments.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  bracket: jsonb('bracket').$type<Record<string, unknown>>().notNull(),
  hash: text('hash').notNull(),
  publishedAt: ts('published_at').notNull().defaultNow(),
  createdAt: now(),
});

export const squads = pgTable(
  'squads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    captainUserId: uuid('captain_user_id').notNull().references(() => users.id),
    visibility: text('visibility').notNull().default('PUBLIC'),
    region: text('region'),
    description: text('description').notNull().default(''),
    createdAt: now(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('squads_slug_unique').on(t.slug)],
);

export const squadMembers = pgTable(
  'squad_members',
  {
    squadId: uuid('squad_id').notNull().references(() => squads.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('MEMBER'),
    status: text('status').notNull().default('ACTIVE'),
    joinedAt: ts('joined_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.squadId, t.userId] })],
);

export const seasons = pgTable(
  'seasons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    onchainId: numeric('onchain_id', { precision: 78, scale: 0 }),
    name: text('name').notNull(),
    startsAt: ts('starts_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    pointsRoot: text('points_root'),
    finalized: boolean('finalized').notNull().default(false),
    createdAt: now(),
  },
  (t) => [uniqueIndex('seasons_onchain_id_unique').on(t.onchainId)],
);

export const reputationRecords = pgTable(
  'reputation_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    competitionId: uuid('competition_id').references(() => competitions.id),
    kind: text('kind').notNull().default('DUEL'),
    rank: integer('rank'),
    ratingBefore: numeric('rating_before', { precision: 10, scale: 2 }).notNull(),
    ratingAfter: numeric('rating_after', { precision: 10, scale: 2 }).notNull(),
    ratingDelta: numeric('rating_delta', { precision: 10, scale: 2 }).notNull(),
    opponentUserId: uuid('opponent_user_id'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('reputation_records_comp_user_unique').on(t.competitionId, t.userId), index('reputation_records_user_idx').on(t.userId)],
);

export const achievements = pgTable(
  'achievements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    unlockedAt: ts('unlocked_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('achievements_user_code_unique').on(t.userId, t.code)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    href: text('href'),
    readAt: ts('read_at'),
    createdAt: now(),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

export const sponsors = pgTable('sponsors', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  walletAddress: text('wallet_address').notNull(),
  competitionId: uuid('competition_id').references(() => competitions.id),
  amountBaseUnits: numeric('amount_base_units', { precision: 38, scale: 0 }).notNull().default('0'),
  token: text('token'),
  txHash: text('tx_hash'),
  status: text('status').notNull().default('PLEDGED'),
  createdAt: now(),
});

export const follows = pgTable(
  'follows',
  {
    followerUserId: uuid('follower_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    followingUserId: uuid('following_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdAt: now(),
  },
  (t) => [primaryKey({ columns: [t.followerUserId, t.followingUserId] })],
);

export const spectatorMessages = pgTable(
  'spectator_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    handle: text('handle').notNull(),
    body: text('body').notNull(),
    hiddenAt: ts('hidden_at'),
    hiddenBy: uuid('hidden_by'),
    createdAt: now(),
  },
  (t) => [index('spectator_messages_comp_created_idx').on(t.competitionId, t.createdAt)],
);

export const spectatorReactions = pgTable(
  'spectator_reactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitionId: uuid('competition_id').notNull().references(() => competitions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: now(),
  },
  (t) => [uniqueIndex('spectator_reactions_unique').on(t.competitionId, t.userId, t.emoji)],
);

// ── Operations & eventing ───────────────────────────────────────────────────

export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull().default(true),
  config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
  updatedBy: uuid('updated_by'),
  updatedAt: updated(),
});

export const chainCursors = pgTable('chain_cursors', {
  id: text('id').primaryKey(),
  chainId: integer('chain_id').notNull(),
  lastBlockNumber: integer('last_block_number').notNull().default(0),
  lastBlockHash: text('last_block_hash'),
  updatedAt: updated(),
});

export const chainEvents = pgTable(
  'chain_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    chainId: integer('chain_id').notNull(),
    contractAddress: text('contract_address').notNull(),
    eventName: text('event_name').notNull(),
    txHash: text('tx_hash').notNull(),
    logIndex: integer('log_index').notNull(),
    blockNumber: integer('block_number').notNull(),
    blockHash: text('block_hash').notNull(),
    args: jsonb('args').$type<Record<string, unknown>>().notNull().default({}),
    processedAt: ts('processed_at'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('chain_events_tx_log_unique').on(t.txHash, t.logIndex), index('chain_events_block_idx').on(t.blockNumber)],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    eventId: uuid('event_id').notNull().defaultRandom(),
    type: text('type').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: text('aggregate_id').notNull(),
    participantId: text('participant_id'),
    eventTimestamp: ts('event_timestamp').notNull(),
    sourceTimestamp: ts('source_timestamp').notNull(),
    ingestedAt: ts('ingested_at').notNull().defaultNow(),
    correlationId: text('correlation_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    source: text('source').notNull(),
    evidenceRef: text('evidence_ref'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
    lastError: text('last_error'),
    publishedAt: ts('published_at'),
    createdAt: now(),
  },
  (t) => [uniqueIndex('outbox_events_event_id_unique').on(t.eventId), uniqueIndex('outbox_events_idempotency_unique').on(t.idempotencyKey), index('outbox_events_status_idx').on(t.status, t.nextAttemptAt)],
);

export const processedEvents = pgTable(
  'processed_events',
  {
    consumer: text('consumer').notNull(),
    eventId: uuid('event_id').notNull(),
    processedAt: ts('processed_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.consumer, t.eventId] })],
);

export const deadLetterEvents = pgTable('dead_letter_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  eventId: uuid('event_id').notNull(),
  consumer: text('consumer').notNull(),
  type: text('type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  error: text('error').notNull(),
  attempts: integer('attempts').notNull().default(0),
  createdAt: now(),
});

export const schemaMigrations = pgTable('schema_migrations', {
  name: text('name').primaryKey(),
  appliedAt: ts('applied_at').notNull().defaultNow(),
});

// ── Inferred types ──────────────────────────────────────────────────────────

export type UserRow = typeof users.$inferSelect;
export type WalletRow = typeof wallets.$inferSelect;
export type TraderProfileRow = typeof traderProfiles.$inferSelect;
export type ConnectedAccountRow = typeof connectedAccounts.$inferSelect;
export type CompetitionRow = typeof competitions.$inferSelect;
export type CompetitionRulesetRow = typeof competitionRulesets.$inferSelect;
export type CompetitionParticipantRow = typeof competitionParticipants.$inferSelect;
export type EquitySnapshotRow = typeof equitySnapshots.$inferSelect;
export type TradingEventRow = typeof tradingEvents.$inferSelect;
export type EvidencePackageRow = typeof evidencePackages.$inferSelect;
export type SettlementRecordRow = typeof settlementRecords.$inferSelect;
export type RewardRow = typeof rewards.$inferSelect;
export type OutboxEventRow = typeof outboxEvents.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type TournamentRow = typeof tournaments.$inferSelect;
export type TournamentParticipantRow = typeof tournamentParticipants.$inferSelect;
