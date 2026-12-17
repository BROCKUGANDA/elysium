// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {DuelRegistry} from "./DuelRegistry.sol";
import {EntryManager} from "./EntryManager.sol";
import {SponsorVault} from "./SponsorVault.sol";
import {CompetitionState} from "./libraries/CompetitionState.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Bonded dispute workflow for proposed results. Resolver rulings are on-chain and auditable.
contract DisputeResolution is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    struct Dispute {
        uint256 id;
        uint256 competitionId;
        address disputant;
        bytes32 reasonHash;
        bytes32 evidenceHash;
        uint256 bond;
        uint8 ruling;
        bool resolved;
        uint64 openedAt;
        uint64 resolvedAt;
    }

    DuelRegistry public immutable duelRegistry;
    EntryManager public immutable entryManager;
    SponsorVault public immutable sponsorVault;

    uint256 public nextDisputeId;
    mapping(uint256 => Dispute) private _disputes;
    mapping(uint256 => uint256) public openDisputeIdByCompetition;

    event DisputeOpened(
        uint256 indexed disputeId,
        uint256 indexed competitionId,
        address indexed disputant,
        uint256 bond,
        bytes32 reasonHash,
        bytes32 evidenceHash
    );
    event DisputeResolved(uint256 indexed disputeId, uint256 indexed competitionId, uint8 ruling, bytes32 resolutionHash);

    constructor(address admin, DuelRegistry duelRegistry_, EntryManager entryManager_, SponsorVault sponsorVault_) {
        require(admin != address(0) && address(duelRegistry_) != address(0) && address(entryManager_) != address(0) && address(sponsorVault_) != address(0), "zero address");
        duelRegistry = duelRegistry_;
        entryManager = entryManager_;
        sponsorVault = sponsorVault_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
    }

    function openDispute(uint256 competitionId, bytes32 reasonHash, bytes32 evidenceHash) external nonReentrant returns (uint256 disputeId) {
        DuelRegistry.Duel memory d = duelRegistry.getDuel(competitionId);
        require(d.state == CompetitionState.DISPUTE_WINDOW, "state");
        require(block.timestamp < d.disputeEndsAt, "window closed");
        require(!d.disputeOpen, "already disputed");
        require(msg.sender == d.creator || msg.sender == d.opponent, "not participant");
        require(openDisputeIdByCompetition[competitionId] == 0, "already resolved");

        uint256 pool = entryManager.totalEntries(competitionId) + sponsorVault.sponsorTotal(competitionId);
        uint256 bond = pool / 100;
        if (bond == 0) bond = 1;
        IERC20(d.token).safeTransferFrom(msg.sender, address(this), bond);

        disputeId = ++nextDisputeId;
        _disputes[disputeId] = Dispute({
            id: disputeId,
            competitionId: competitionId,
            disputant: msg.sender,
            reasonHash: reasonHash,
            evidenceHash: evidenceHash,
            bond: bond,
            ruling: 0,
            resolved: false,
            openedAt: uint64(block.timestamp),
            resolvedAt: 0
        });
        openDisputeIdByCompetition[competitionId] = disputeId;
        duelRegistry.markDisputed(competitionId);
        emit DisputeOpened(disputeId, competitionId, msg.sender, bond, reasonHash, evidenceHash);
    }

    /// @param ruling 0 = UPHOLD, 1 = OVERTURN, 2 = INVALIDATE
    function resolve(uint256 disputeId, uint8 ruling, bytes32 resolutionHash) external onlyRole(RESOLVER_ROLE) nonReentrant {
        Dispute storage dispute = _disputes[disputeId];
        require(dispute.id != 0, "not found");
        require(!dispute.resolved, "already resolved");
        require(ruling <= 2, "ruling");
        dispute.resolved = true;
        dispute.ruling = ruling;
        dispute.resolvedAt = uint64(block.timestamp);
        duelRegistry.markDisputeResolved(dispute.competitionId, ruling);
        DuelRegistry.Duel memory d = duelRegistry.getDuel(dispute.competitionId);
        IERC20(d.token).safeTransfer(dispute.disputant, dispute.bond);
        emit DisputeResolved(disputeId, dispute.competitionId, ruling, resolutionHash);
    }

    function getDispute(uint256 disputeId) external view returns (Dispute memory) {
        return _disputes[disputeId];
    }
}
