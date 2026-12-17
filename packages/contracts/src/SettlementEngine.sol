// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CompetitionState} from "./libraries/CompetitionState.sol";
import {DuelRegistry} from "./DuelRegistry.sol";
import {EntryManager} from "./EntryManager.sol";
import {SponsorVault} from "./SponsorVault.sol";
import {CompetitionEscrow} from "./CompetitionEscrow.sol";
import {PrizeDistribution} from "./PrizeDistribution.sol";
import {EvidenceCommitment} from "./EvidenceCommitment.sol";
import {PerformanceAttestation} from "./PerformanceAttestation.sol";
import {EmergencyPauseController} from "./EmergencyPauseController.sol";

/// @notice Optimistic settlement: verifies threshold attestations, anchors evidence, waits out the dispute window,
/// then creates pull-payment allocations.
contract SettlementEngine is AccessControl, ReentrancyGuard {
    struct ResultProposal {
        uint256 competitionId;
        address[] beneficiaries;
        uint256[] amounts;
        uint256 protocolFeeAmount;
        bytes32 resultHash;
        bytes32 evidenceHash;
        bytes32 merkleRoot;
        bytes32 payoutHash;
        uint64 deadline;
        bytes[] signatures;
        string uri;
    }

    struct PayoutData {
        address[] beneficiaries;
        uint256[] amounts;
        uint256 feeAmount;
        bytes32 resultHash;
        bytes32 evidenceHash;
        bytes32 merkleRoot;
        bool exists;
    }

    DuelRegistry public immutable duelRegistry;
    EntryManager public immutable entryManager;
    SponsorVault public immutable sponsorVault;
    CompetitionEscrow public immutable escrow;
    PrizeDistribution public immutable prizeDistribution;
    EvidenceCommitment public immutable evidenceCommitment;
    PerformanceAttestation public immutable performanceAttestation;
    EmergencyPauseController public immutable pauseController;
    address public immutable treasuryController;

    mapping(uint256 => PayoutData) private _payouts;
    mapping(uint256 => bool) public refundsAllocated;

    event ResultProposed(
        uint256 indexed competitionId,
        bytes32 resultHash,
        bytes32 evidenceHash,
        bytes32 merkleRoot,
        bytes32 payoutHash,
        uint64 disputeEndsAt
    );
    event ResultFinalized(uint256 indexed competitionId, bytes32 resultHash, bytes32 evidenceHash);
    event RefundsAllocated(uint256 indexed competitionId, uint256 entriesRefunded, uint256 sponsorsRefunded);

    constructor(
        address admin,
        DuelRegistry duelRegistry_,
        EntryManager entryManager_,
        SponsorVault sponsorVault_,
        CompetitionEscrow escrow_,
        PrizeDistribution prizeDistribution_,
        EvidenceCommitment evidenceCommitment_,
        PerformanceAttestation performanceAttestation_,
        EmergencyPauseController pauseController_,
        address treasuryController_
    ) {
        require(
            admin != address(0) && address(duelRegistry_) != address(0) && address(entryManager_) != address(0)
                && address(sponsorVault_) != address(0) && address(escrow_) != address(0)
                && address(prizeDistribution_) != address(0) && address(evidenceCommitment_) != address(0)
                && address(performanceAttestation_) != address(0) && address(pauseController_) != address(0)
                && treasuryController_ != address(0),
            "zero address"
        );
        duelRegistry = duelRegistry_;
        entryManager = entryManager_;
        sponsorVault = sponsorVault_;
        escrow = escrow_;
        prizeDistribution = prizeDistribution_;
        evidenceCommitment = evidenceCommitment_;
        performanceAttestation = performanceAttestation_;
        pauseController = pauseController_;
        treasuryController = treasuryController_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function proposeResult(ResultProposal calldata p) external {
        if (pauseController.isPaused(pauseController.ACTION_PROPOSE_RESULT())) revert("protocol paused");
        DuelRegistry.Duel memory d = duelRegistry.getDuel(p.competitionId);
        bool settling = d.state == CompetitionState.SETTLING;
        bool replacing = d.state == CompetitionState.DISPUTE_WINDOW && d.overturned;
        require(settling || replacing, "state");
        require(p.beneficiaries.length == p.amounts.length, "length");
        require(p.deadline >= block.timestamp, "deadline");

        bytes32 expectedPayoutHash = keccak256(abi.encode(p.competitionId, p.beneficiaries, p.amounts, p.protocolFeeAmount));
        require(expectedPayoutHash == p.payoutHash, "payout hash");

        uint256 pool = entryManager.totalEntries(p.competitionId) + sponsorVault.sponsorTotal(p.competitionId);
        uint256 sum = p.protocolFeeAmount;
        for (uint256 i = 0; i < p.amounts.length; i++) {
            require(p.amounts[i] > 0, "amount=0");
            sum += p.amounts[i];
        }
        require(sum == pool, "pool accounting");

        PerformanceAttestation.ResultAttestation memory att = PerformanceAttestation.ResultAttestation({
            competitionId: p.competitionId,
            resultHash: p.resultHash,
            evidenceHash: p.evidenceHash,
            merkleRoot: p.merkleRoot,
            payoutHash: p.payoutHash,
            deadline: p.deadline
        });
        require(performanceAttestation.verifySignatures(att, p.signatures), "attestation");

        evidenceCommitment.commit(p.competitionId, p.evidenceHash, p.merkleRoot, p.uri);

        PayoutData storage data = _payouts[p.competitionId];
        data.beneficiaries = p.beneficiaries;
        data.amounts = p.amounts;
        data.feeAmount = p.protocolFeeAmount;
        data.resultHash = p.resultHash;
        data.evidenceHash = p.evidenceHash;
        data.merkleRoot = p.merkleRoot;
        data.exists = true;

        uint64 disputeEndsAt = uint64(block.timestamp) + d.disputeWindowSeconds;
        duelRegistry.markProposed(p.competitionId, p.resultHash, p.evidenceHash, p.merkleRoot, p.payoutHash, disputeEndsAt);
        emit ResultProposed(p.competitionId, p.resultHash, p.evidenceHash, p.merkleRoot, p.payoutHash, disputeEndsAt);
    }

    function finalizeResult(uint256 competitionId) external nonReentrant {
        DuelRegistry.Duel memory d = duelRegistry.getDuel(competitionId);
        PayoutData storage data = _payouts[competitionId];
        require(data.exists, "no proposal");
        duelRegistry.markFinalized(competitionId);
        prizeDistribution.allocatePrize(competitionId, d.token, data.beneficiaries, data.amounts);
        escrow.allocateFee(competitionId, d.token, data.feeAmount, treasuryController);
        emit ResultFinalized(competitionId, data.resultHash, data.evidenceHash);
    }

    function allocateRefunds(uint256 competitionId) external nonReentrant {
        DuelRegistry.Duel memory d = duelRegistry.getDuel(competitionId);
        require(d.state == CompetitionState.CANCELLED || d.state == CompetitionState.INVALIDATED, "not refundable");
        require(!refundsAllocated[competitionId], "refunds allocated");
        refundsAllocated[competitionId] = true;
        address token = d.token;

        address[] memory participants = entryManager.participantsOf(competitionId);
        for (uint256 i = 0; i < participants.length; i++) {
            uint256 amount = entryManager.entryOf(competitionId, participants[i]);
            if (amount > 0) {
                prizeDistribution.allocateRefund(competitionId, token, participants[i], amount);
            }
        }
        (address[] memory sponsors, uint256[] memory sponsorAmounts) = sponsorVault.getSponsors(competitionId);
        for (uint256 i = 0; i < sponsors.length; i++) {
            if (sponsorAmounts[i] > 0) {
                prizeDistribution.allocateRefund(competitionId, token, sponsors[i], sponsorAmounts[i]);
            }
        }
        prizeDistribution.markRefundsAllocated(competitionId);
        emit RefundsAllocated(competitionId, participants.length, sponsors.length);
    }
}
