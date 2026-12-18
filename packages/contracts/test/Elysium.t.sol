// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {CompetitionState} from "../src/libraries/CompetitionState.sol";
import {EmergencyPauseController} from "../src/EmergencyPauseController.sol";
import {TreasuryController} from "../src/TreasuryController.sol";
import {RulesetRegistry} from "../src/RulesetRegistry.sol";
import {CompetitionEscrow} from "../src/CompetitionEscrow.sol";
import {EntryManager} from "../src/EntryManager.sol";
import {PrizeDistribution} from "../src/PrizeDistribution.sol";
import {EvidenceCommitment} from "../src/EvidenceCommitment.sol";
import {PerformanceAttestation} from "../src/PerformanceAttestation.sol";
import {DuelRegistry} from "../src/DuelRegistry.sol";
import {SponsorVault} from "../src/SponsorVault.sol";
import {SettlementEngine} from "../src/SettlementEngine.sol";
import {DisputeResolution} from "../src/DisputeResolution.sol";
import {ReputationRegistry} from "../src/ReputationRegistry.sol";
import {SeasonManager} from "../src/SeasonManager.sol";
import {TournamentRegistry} from "../src/TournamentRegistry.sol";
import {TournamentEscrow} from "../src/TournamentEscrow.sol";
import {ElysiumCompetitionFactory} from "../src/ElysiumCompetitionFactory.sol";
import {MockERC20} from "./MockERC20.sol";
import {FeeOnTransferToken} from "./FeeOnTransferToken.sol";
import {ReentrantToken, ReentrancyAttacker, IClaimable} from "./ReentrancyAttacker.sol";

contract ElysiumTest is Test {
    EmergencyPauseController pauseController;
    TreasuryController treasury;
    RulesetRegistry rulesetRegistry;
    CompetitionEscrow escrow;
    EntryManager entryManager;
    PrizeDistribution prizeDistribution;
    EvidenceCommitment evidenceCommitment;
    PerformanceAttestation performanceAttestation;
    DuelRegistry duelRegistry;
    SponsorVault sponsorVault;
    SettlementEngine settlementEngine;
    DisputeResolution disputeResolution;
    ReputationRegistry reputationRegistry;
    SeasonManager seasonManager;
    TournamentRegistry tournamentRegistry;
    TournamentEscrow tournamentEscrow;
    ElysiumCompetitionFactory factory;

    MockERC20 token;

    address alice = address(0xA11CE);
    address bob = address(0xB0B);
    address treasuryRecipient = address(0x7EA5);
    uint256 attestorPk = 0xA7705E;
    address attestor;

    uint256 constant ENTRY = 100_000_000; // 100 tUSDC
    uint256 constant FEE = 10_000_000; // 5% of 200
    uint256 constant PRIZE = 190_000_000;
    uint256 constant START_TIME = 1_800_000_000;

    function setUp() public {
        vm.warp(START_TIME);
        attestor = vm.addr(attestorPk);

        pauseController = new EmergencyPauseController(address(this));
        treasury = new TreasuryController(address(this), treasuryRecipient);
        rulesetRegistry = new RulesetRegistry(address(this));
        escrow = new CompetitionEscrow(address(this));
        entryManager = new EntryManager(address(this), escrow);
        prizeDistribution = new PrizeDistribution(address(this), escrow);
        evidenceCommitment = new EvidenceCommitment(address(this));

        address[] memory signers = new address[](1);
        signers[0] = attestor;
        performanceAttestation = new PerformanceAttestation(address(this), signers, 1);
        sponsorVault = new SponsorVault(address(this), escrow);
        duelRegistry = new DuelRegistry(address(this), entryManager, pauseController);
        settlementEngine = new SettlementEngine(
            address(this),
            duelRegistry,
            entryManager,
            sponsorVault,
            escrow,
            prizeDistribution,
            evidenceCommitment,
            performanceAttestation,
            pauseController,
            address(treasury)
        );
        disputeResolution = new DisputeResolution(address(this), duelRegistry, entryManager, sponsorVault);
        tournamentRegistry = new TournamentRegistry(address(this));
        factory = new ElysiumCompetitionFactory(address(this), duelRegistry, tournamentRegistry, rulesetRegistry, pauseController);
        reputationRegistry = new ReputationRegistry(address(this));
        seasonManager = new SeasonManager(address(this));

        treasury.grantRole(keccak256("ESCROW_ROLE"), address(escrow));
        escrow.grantRole(keccak256("ENTRY_ROLE"), address(entryManager));
        escrow.grantRole(keccak256("SPONSOR_ROLE"), address(sponsorVault));
        escrow.grantRole(keccak256("SETTLEMENT_ROLE"), address(settlementEngine));
        escrow.grantRole(keccak256("DISTRIBUTION_ROLE"), address(prizeDistribution));
        entryManager.grantRole(keccak256("ENTRY_ROLE"), address(duelRegistry));
        entryManager.grantRole(keccak256("ENTRY_ROLE"), address(tournamentRegistry));
        prizeDistribution.grantRole(keccak256("SETTLEMENT_ROLE"), address(settlementEngine));
        evidenceCommitment.grantRole(keccak256("SETTLEMENT_ROLE"), address(settlementEngine));
        duelRegistry.grantRole(keccak256("FACTORY_ROLE"), address(factory));
        duelRegistry.grantRole(keccak256("SETTLEMENT_ROLE"), address(settlementEngine));
        duelRegistry.grantRole(keccak256("DISPUTE_ROLE"), address(disputeResolution));
        rulesetRegistry.grantRole(keccak256("FACTORY_ROLE"), address(factory));
        tournamentRegistry.grantRole(keccak256("FACTORY_ROLE"), address(factory));
        tournamentRegistry.grantRole(keccak256("ATTESTOR_ROLE"), address(this));
        reputationRegistry.grantRole(keccak256("KEEPER_ROLE"), address(this));
        seasonManager.grantRole(keccak256("ATTESTOR_ROLE"), address(this));

        token = new MockERC20("Test USD", "tUSDC", 6);
        token.mint(alice, 1_000_000_000);
        token.mint(bob, 1_000_000_000);
        vm.prank(alice);
        token.approve(address(escrow), type(uint256).max);
        vm.prank(bob);
        token.approve(address(escrow), type(uint256).max);
        vm.prank(bob);
        token.approve(address(disputeResolution), type(uint256).max);
        vm.prank(alice);
        token.approve(address(disputeResolution), type(uint256).max);

        tournamentEscrow = new TournamentEscrow(address(this));
        tournamentEscrow.grantRole(keccak256("DISTRIBUTION_ROLE"), address(this));
        tournamentEscrow.setTokenApproved(address(token), true);
        vm.prank(alice);
        token.approve(address(tournamentEscrow), type(uint256).max);
        vm.prank(bob);
        token.approve(address(tournamentEscrow), type(uint256).max);
    }

    function _params(bytes32 ref, address stakeToken, uint256 entry)
        internal
        view
        returns (DuelRegistry.DuelParams memory)
    {
        return DuelRegistry.DuelParams({
            clientRef: ref,
            rulesetHash: keccak256("ruleset-v1"),
            rulesetUri: "https://localhost/rulesets/1",
            token: stakeToken,
            entryAmount: entry,
            registrationStartsAt: uint64(block.timestamp),
            registrationEndsAt: uint64(block.timestamp + 100),
            startsAt: uint64(block.timestamp + 200),
            durationSeconds: 300,
            disputeWindowSeconds: 600
        });
    }

    function _createOpenJoinedDuel(bytes32 ref, address stakeToken, uint256 entry)
        internal
        returns (uint256 id, uint64 endedAt)
    {
        DuelRegistry.DuelParams memory p = _params(ref, stakeToken, entry);
        vm.prank(alice);
        id = factory.createDuel(p);
        duelRegistry.openRegistration(id);
        vm.prank(bob);
        duelRegistry.joinDuel(id);
        vm.warp(p.startsAt);
        duelRegistry.startDuel(id);
        endedAt = p.startsAt + p.durationSeconds;
        vm.warp(endedAt);
        duelRegistry.beginSettlement(id);
    }

    function _proposal(uint256 id, address beneficiary, uint256 prizeAmount, uint256 feeAmount, uint256 pk)
        internal
        view
        returns (SettlementEngine.ResultProposal memory)
    {
        address[] memory beneficiaries = new address[](1);
        beneficiaries[0] = beneficiary;
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = prizeAmount;
        uint64 deadline = uint64(block.timestamp + 3600);
        bytes32 resultHash = keccak256("result-1");
        bytes32 evidenceHash = keccak256("evidence-1");
        bytes32 merkleRoot = keccak256("merkle-1");
        bytes32 payoutHash = keccak256(abi.encode(id, beneficiaries, amounts, feeAmount));

        PerformanceAttestation.ResultAttestation memory att = PerformanceAttestation.ResultAttestation({
            competitionId: id,
            resultHash: resultHash,
            evidenceHash: evidenceHash,
            merkleRoot: merkleRoot,
            payoutHash: payoutHash,
            deadline: deadline
        });
        bytes32 digest = performanceAttestation.hashAttestation(att);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        bytes[] memory signatures = new bytes[](1);
        signatures[0] = abi.encodePacked(r, s, v);

        return SettlementEngine.ResultProposal({
            competitionId: id,
            beneficiaries: beneficiaries,
            amounts: amounts,
            protocolFeeAmount: feeAmount,
            resultHash: resultHash,
            evidenceHash: evidenceHash,
            merkleRoot: merkleRoot,
            payoutHash: payoutHash,
            deadline: deadline,
            signatures: signatures,
            uri: "http://localhost:4000/api/v1/evidence/evidence-1"
        });
    }

    function _settleAndPropose(uint256 id) internal {
        SettlementEngine.ResultProposal memory p = _proposal(id, alice, PRIZE, FEE, attestorPk);
        settlementEngine.proposeResult(p);
    }

    function testFullLifecycleAndClaim() public {
        (uint256 id, uint64 endedAt) = _createOpenJoinedDuel(keccak256("duel-1"), address(token), ENTRY);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.SETTLING));

        _settleAndPropose(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.DISPUTE_WINDOW));
        assertEq(evidenceCommitment.commitmentCount(id), 1);
        assertEq(escrow.liabilityOf(id), 2 * ENTRY);

        vm.expectRevert();
        settlementEngine.finalizeResult(id);

        vm.warp(endedAt + 600);
        settlementEngine.finalizeResult(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.FINALIZED));
        assertEq(treasury.feesAccrued(address(token)), FEE);
        assertEq(escrow.liabilityOf(id), PRIZE);
        assertEq(token.balanceOf(address(escrow)), PRIZE);

        uint256 beforeClaim = token.balanceOf(alice);
        vm.prank(alice);
        prizeDistribution.claim(id);
        assertEq(token.balanceOf(alice) - beforeClaim, PRIZE);
        assertEq(token.balanceOf(alice), 1_090_000_000);
        assertEq(escrow.liabilityOf(id), 0);
        assertEq(token.balanceOf(address(escrow)), 0);

        vm.expectRevert("nothing to claim");
        vm.prank(alice);
        prizeDistribution.claim(id);

        EvidenceCommitment.Commitment memory c = evidenceCommitment.latest(id);
        assertEq(c.evidenceHash, keccak256("evidence-1"));
        assertEq(c.merkleRoot, keccak256("merkle-1"));
        assertEq(address(prizeDistribution.tokenOfCompetition(id)), address(token));
    }

    function testOnlyAuthorizedProposal() public {
        (uint256 id,) = _createOpenJoinedDuel(keccak256("duel-2"), address(token), ENTRY);
        SettlementEngine.ResultProposal memory p = _proposal(id, alice, PRIZE, FEE, 0xBADC0DE);
        vm.expectRevert("attestation");
        settlementEngine.proposeResult(p);
    }

    function testPauseJoinAndCreateOnly() public {
        DuelRegistry.DuelParams memory p = _params(keccak256("duel-3"), address(token), ENTRY);
        vm.prank(alice);
        uint256 id = factory.createDuel(p);
        duelRegistry.openRegistration(id);

        pauseController.pause(pauseController.ACTION_JOIN_DUEL());
        vm.prank(bob);
        vm.expectRevert();
        duelRegistry.joinDuel(id);
        pauseController.unpause(pauseController.ACTION_JOIN_DUEL());
        vm.prank(bob);
        duelRegistry.joinDuel(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.READY));

        pauseController.pause(pauseController.ACTION_CREATE_DUEL());
        DuelRegistry.DuelParams memory p2 = _params(keccak256("duel-4"), address(token), ENTRY);
        vm.prank(alice);
        vm.expectRevert("protocol paused");
        factory.createDuel(p2);
    }

    function testPauseDuelAndResume() public {
        DuelRegistry.DuelParams memory p = _params(keccak256("duel-5"), address(token), ENTRY);
        vm.prank(alice);
        uint256 id = factory.createDuel(p);
        duelRegistry.pauseDuel(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.PAUSED));
        duelRegistry.resumeDuel(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.PUBLISHED));
    }

    function testCancelUnfilledAndRefund() public {
        DuelRegistry.DuelParams memory p = _params(keccak256("duel-6"), address(token), ENTRY);
        vm.prank(alice);
        uint256 id = factory.createDuel(p);
        vm.warp(p.registrationEndsAt);
        duelRegistry.cancelUnfilled(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.CANCELLED));
        settlementEngine.allocateRefunds(id);
        uint256 beforeRefund = token.balanceOf(alice);
        vm.prank(alice);
        prizeDistribution.claimRefund(id);
        assertEq(token.balanceOf(alice) - beforeRefund, ENTRY);
        assertEq(escrow.liabilityOf(id), 0);
    }

    function testDisputeInvalidateRefundsBoth() public {
        (uint256 id,) = _createOpenJoinedDuel(keccak256("duel-7"), address(token), ENTRY);
        _settleAndPropose(id);

        uint256 bobBeforeBond = token.balanceOf(bob);
        vm.prank(bob);
        uint256 disputeId = disputeResolution.openDispute(id, keccak256("reason"), keccak256("evidence-1"));
        assertEq(bobBeforeBond - token.balanceOf(bob), 2_000_000);

        disputeResolution.resolve(disputeId, 2, keccak256("resolution-invalidate"));
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.INVALIDATED));
        assertEq(token.balanceOf(bob), bobBeforeBond);

        settlementEngine.allocateRefunds(id);
        vm.prank(alice);
        prizeDistribution.claimRefund(id);
        vm.prank(bob);
        prizeDistribution.claimRefund(id);
        assertEq(token.balanceOf(alice), 1_000_000_000);
        assertEq(token.balanceOf(bob), 1_000_000_000);
        assertEq(escrow.liabilityOf(id), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function testDisputeUpheldFinalizesEarly() public {
        (uint256 id,) = _createOpenJoinedDuel(keccak256("duel-8"), address(token), ENTRY);
        _settleAndPropose(id);
        vm.prank(alice);
        uint256 disputeId = disputeResolution.openDispute(id, keccak256("reason"), keccak256("evidence-1"));
        vm.expectRevert();
        settlementEngine.finalizeResult(id);
        disputeResolution.resolve(disputeId, 0, keccak256("resolution-upheld"));
        settlementEngine.finalizeResult(id);
        assertEq(uint8(duelRegistry.stateOf(id)), uint8(CompetitionState.FINALIZED));
    }

    function testFeeOnTransferRejected() public {
        FeeOnTransferToken feeToken = new FeeOnTransferToken();
        feeToken.mint(alice, 1_000_000_000);
        vm.prank(alice);
        feeToken.approve(address(escrow), type(uint256).max);

        DuelRegistry.DuelParams memory p = _params(keccak256("duel-9"), address(feeToken), ENTRY);
        vm.prank(alice);
        vm.expectRevert("fee-on-transfer unsupported");
        factory.createDuel(p);
    }

    function testReentrancyOnClaimBlocked() public {
        ReentrantToken rt = new ReentrantToken();
        rt.mint(alice, 1_000_000_000);
        rt.mint(bob, 1_000_000_000);
        vm.prank(alice);
        rt.approve(address(escrow), type(uint256).max);
        vm.prank(bob);
        rt.approve(address(escrow), type(uint256).max);

        (uint256 id,) = _createOpenJoinedDuel(keccak256("duel-10"), address(rt), ENTRY);
        ReentrancyAttacker attacker = new ReentrancyAttacker(IClaimable(address(prizeDistribution)), id);
        SettlementEngine.ResultProposal memory p = _proposal(id, address(attacker), PRIZE, FEE, attestorPk);
        settlementEngine.proposeResult(p);
        vm.warp(block.timestamp + 601);
        settlementEngine.finalizeResult(id);

        rt.setHook(address(attacker), abi.encode(id), true);
        attacker.attack();
        assertEq(rt.balanceOf(address(attacker)), PRIZE);
        assertEq(attacker.reentryAttempts(), 1);
        assertTrue(attacker.reentryReverted());
        assertEq(escrow.liabilityOf(id), 0);
    }

    function testAdminCannotMoveEscrowFunds() public {
        (uint256 id,) = _createOpenJoinedDuel(keccak256("duel-11"), address(token), ENTRY);
        vm.expectRevert();
        escrow.releasePayout(id, address(token), alice, 1);
        vm.expectRevert();
        escrow.allocateFee(id, address(token), 1, address(treasury));
    }

    function testMainnetFactoryRefused() public {
        vm.chainId(99901);
        vm.expectRevert("mainnet disabled");
        new ElysiumCompetitionFactory(address(this), duelRegistry, tournamentRegistry, rulesetRegistry, pauseController);
        vm.chainId(31337);
    }

    function testReputationAndSeasonAnchors() public {
        reputationRegistry.recordResult(1, alice, 1, 16, 1216);
        assertTrue(reputationRegistry.recorded(1, alice));
        vm.expectRevert("already recorded");
        reputationRegistry.recordResult(1, alice, 1, 16, 1216);

        uint256 seasonId = seasonManager.createSeason("Season 1", uint64(block.timestamp), uint64(block.timestamp + 30 days));
        vm.expectRevert();
        vm.prank(attestor);
        seasonManager.finalizeSeason(seasonId, keccak256("points"));
        seasonManager.finalizeSeason(seasonId, keccak256("points"));
        assertTrue(seasonManager.getSeason(seasonId).finalized);
    }

    function testTournamentRegistryLifecycle() public {
        TournamentRegistry.TournamentParams memory tp = TournamentRegistry.TournamentParams({
            clientRef: keccak256("tournament-1"),
            rulesetHash: keccak256("ruleset-v1"),
            rulesetUri: "https://localhost/rulesets/1",
            title: "Opening Championship",
            format: "SINGLE_ELIMINATION",
            startsAt: uint64(block.timestamp + 1000),
            maxParticipants: 8
        });
        vm.prank(alice);
        uint256 tid = factory.createTournament(tp);
        vm.prank(alice);
        tournamentRegistry.openRegistration(tid);
        vm.prank(alice);
        tournamentRegistry.lockRoster(tid, keccak256("roster"));
        vm.prank(alice);
        tournamentRegistry.commitBracket(tid, keccak256("bracket"));
        vm.warp(tp.startsAt);
        tournamentRegistry.startTournament(tid);
        tournamentRegistry.finalizeTournament(tid, alice, keccak256("result"));
        TournamentRegistry.Tournament memory t = tournamentRegistry.getTournament(tid);
        assertEq(uint8(t.state), uint8(CompetitionState.FINALIZED));
        assertEq(t.winner, alice);
    }

    function testTournamentEscrowDepositPayoutRefund() public {
        uint256 paidId = 42;
        vm.prank(alice);
        tournamentEscrow.deposit(paidId, address(token), ENTRY);
        vm.prank(bob);
        tournamentEscrow.deposit(paidId, address(token), ENTRY);
        assertEq(tournamentEscrow.liabilityOf(paidId), 2 * ENTRY);
        assertEq(tournamentEscrow.depositedBy(paidId, alice), ENTRY);

        tournamentEscrow.releasePayout(paidId, address(token), alice, 2 * ENTRY);
        assertEq(tournamentEscrow.liabilityOf(paidId), 0);
        assertEq(token.balanceOf(alice), 1_000_000_000 + ENTRY);

        uint256 refundId = 43;
        vm.prank(alice);
        tournamentEscrow.deposit(refundId, address(token), ENTRY);
        vm.prank(bob);
        tournamentEscrow.deposit(refundId, address(token), ENTRY);
        tournamentEscrow.releaseRefund(refundId, address(token), alice, ENTRY);
        tournamentEscrow.releaseRefund(refundId, address(token), bob, ENTRY);
        assertEq(tournamentEscrow.liabilityOf(refundId), 0);
        assertEq(tournamentEscrow.totalLiabilityByToken(address(token)), 0);
        assertEq(token.balanceOf(bob), 1_000_000_000 - ENTRY);
    }

    function testTournamentEscrowRejectsOverReleaseAndForeignCallers() public {
        uint256 tid = 44;
        vm.prank(alice);
        tournamentEscrow.deposit(tid, address(token), ENTRY);
        vm.expectRevert("liability");
        tournamentEscrow.releasePayout(tid, address(token), alice, ENTRY + 1);
        vm.prank(bob);
        vm.expectRevert();
        tournamentEscrow.releasePayout(tid, address(token), bob, 1);
        vm.expectRevert("refund exceeds deposit");
        tournamentEscrow.releaseRefund(tid, address(token), bob, 1);
    }

    function testTournamentEscrowRequiresApprovedToken() public {
        tournamentEscrow.setTokenApproved(address(token), false);
        vm.prank(alice);
        vm.expectRevert("token not approved");
        tournamentEscrow.deposit(44, address(token), ENTRY);
    }

    function testOnlyAdminApprovesEscrowTokens() public {
        vm.prank(bob);
        vm.expectRevert();
        tournamentEscrow.setTokenApproved(address(token), true);
    }
}
