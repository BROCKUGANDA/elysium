// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {CompetitionState} from "./libraries/CompetitionState.sol";
import {EntryManager} from "./EntryManager.sol";
import {EmergencyPauseController} from "./EmergencyPauseController.sol";

/// @notice Duel lifecycle state machine and immutable match parameters.
contract DuelRegistry is AccessControl {
    bytes32 public constant FACTORY_ROLE = keccak256("FACTORY_ROLE");
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");
    bytes32 public constant DISPUTE_ROLE = keccak256("DISPUTE_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    struct DuelParams {
        bytes32 clientRef;
        bytes32 rulesetHash;
        string rulesetUri;
        address token;
        uint256 entryAmount;
        uint64 registrationStartsAt;
        uint64 registrationEndsAt;
        uint64 startsAt;
        uint64 durationSeconds;
        uint32 disputeWindowSeconds;
    }

    struct Duel {
        uint256 id;
        bytes32 clientRef;
        address creator;
        address opponent;
        bytes32 rulesetHash;
        address token;
        uint256 entryAmount;
        uint64 registrationStartsAt;
        uint64 registrationEndsAt;
        uint64 startsAt;
        uint64 endedAt;
        uint32 disputeWindowSeconds;
        CompetitionState state;
        CompetitionState pausedFrom;
        uint64 disputeEndsAt;
        bool disputeOpen;
        bool upheldEarly;
        bool overturned;
        bytes32 resultHash;
        bytes32 evidenceHash;
        bytes32 merkleRoot;
        bytes32 payoutHash;
    }

    EntryManager public immutable entryManager;
    EmergencyPauseController public immutable pauseController;

    uint256 public nextDuelId;
    mapping(uint256 => Duel) private _duels;
    mapping(bytes32 => uint256) public duelIdByClientRef;

    event DuelCreated(
        uint256 indexed competitionId,
        bytes32 indexed clientRef,
        address indexed creator,
        bytes32 rulesetHash,
        address token,
        uint256 entryAmount,
        uint64 startsAt,
        uint64 endedAt
    );
    event RegistrationOpened(uint256 indexed competitionId);
    event DuelJoined(uint256 indexed competitionId, address indexed opponent);
    event DuelReady(uint256 indexed competitionId);
    event DuelStarted(uint256 indexed competitionId, uint64 startsAt, uint64 endedAt);
    event DuelSettlementBegan(uint256 indexed competitionId);
    event DuelResultProposed(
        uint256 indexed competitionId,
        bytes32 resultHash,
        bytes32 evidenceHash,
        bytes32 merkleRoot,
        bytes32 payoutHash,
        uint64 disputeEndsAt
    );
    event DuelFinalized(uint256 indexed competitionId);
    event DuelCancelled(uint256 indexed competitionId);
    event DuelInvalidated(uint256 indexed competitionId);
    event DuelPaused(uint256 indexed competitionId, CompetitionState pausedFrom);
    event DuelResumed(uint256 indexed competitionId, CompetitionState state);
    event DuelDisputed(uint256 indexed competitionId, address indexed by);
    event DuelDisputeResolved(uint256 indexed competitionId, uint8 ruling);

    error InvalidState(CompetitionState current, string expected);
    error ProtocolPaused();
    error InvalidParams(string reason);
    error NotParticipant();
    error DuplicateClientRef();

    constructor(address admin, EntryManager entryManager_, EmergencyPauseController pauseController_) {
        require(admin != address(0) && address(entryManager_) != address(0) && address(pauseController_) != address(0), "zero address");
        entryManager = entryManager_;
        pauseController = pauseController_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    modifier inState(uint256 id, CompetitionState expected) {
        if (_duels[id].state != expected) revert InvalidState(_duels[id].state, _name(expected));
        _;
    }

    function _name(CompetitionState s) private pure returns (string memory) {
        if (s == CompetitionState.PUBLISHED) return "PUBLISHED";
        if (s == CompetitionState.REGISTRATION) return "REGISTRATION";
        if (s == CompetitionState.READY) return "READY";
        if (s == CompetitionState.ACTIVE) return "ACTIVE";
        if (s == CompetitionState.SETTLING) return "SETTLING";
        if (s == CompetitionState.DISPUTE_WINDOW) return "DISPUTE_WINDOW";
        if (s == CompetitionState.FINALIZED) return "FINALIZED";
        if (s == CompetitionState.PAUSED) return "PAUSED";
        return "OTHER";
    }

    function createDuel(DuelParams calldata p, address creator) external onlyRole(FACTORY_ROLE) returns (uint256 id) {
        if (creator == address(0)) revert InvalidParams("creator=0");
        if (p.token == address(0)) revert InvalidParams("token=0");
        if (p.entryAmount == 0) revert InvalidParams("entry=0");
        if (p.durationSeconds < 300 || p.durationSeconds > 86_400) revert InvalidParams("duration");
        if (p.disputeWindowSeconds < 60 || p.disputeWindowSeconds > 604_800) revert InvalidParams("dispute window");
        if (p.registrationStartsAt > p.registrationEndsAt) revert InvalidParams("registration start");
        if (p.registrationEndsAt >= p.startsAt) revert InvalidParams("registration end");
        if (p.startsAt <= block.timestamp) revert InvalidParams("start");
        if (duelIdByClientRef[p.clientRef] != 0) revert DuplicateClientRef();

        id = ++nextDuelId;
        duelIdByClientRef[p.clientRef] = id;
        Duel storage d = _duels[id];
        d.id = id;
        d.clientRef = p.clientRef;
        d.creator = creator;
        d.rulesetHash = p.rulesetHash;
        d.token = p.token;
        d.entryAmount = p.entryAmount;
        d.registrationStartsAt = p.registrationStartsAt;
        d.registrationEndsAt = p.registrationEndsAt;
        d.startsAt = p.startsAt;
        d.endedAt = p.startsAt + p.durationSeconds;
        d.disputeWindowSeconds = p.disputeWindowSeconds;
        d.state = CompetitionState.PUBLISHED;
        entryManager.lockEntry(id, p.token, creator, p.entryAmount);
        emit DuelCreated(id, p.clientRef, creator, p.rulesetHash, p.token, p.entryAmount, p.startsAt, d.endedAt);
    }

    function openRegistration(uint256 id) external inState(id, CompetitionState.PUBLISHED) {
        Duel storage d = _duels[id];
        if (block.timestamp < d.registrationStartsAt) revert InvalidParams("registration not open");
        d.state = CompetitionState.REGISTRATION;
        emit RegistrationOpened(id);
    }

    function joinDuel(uint256 id) external inState(id, CompetitionState.REGISTRATION) {
        if (pauseController.isPaused(pauseController.ACTION_JOIN_DUEL())) revert ProtocolPaused();
        Duel storage d = _duels[id];
        if (block.timestamp >= d.registrationEndsAt) revert InvalidParams("registration ended");
        if (msg.sender == d.creator) revert InvalidParams("self join");
        if (d.opponent != address(0)) revert InvalidParams("full");
        d.opponent = msg.sender;
        d.state = CompetitionState.READY;
        entryManager.lockEntry(id, d.token, msg.sender, d.entryAmount);
        emit DuelJoined(id, msg.sender);
        emit DuelReady(id);
    }

    function cancelUnfilled(uint256 id) external {
        Duel storage d = _duels[id];
        if (d.state != CompetitionState.PUBLISHED && d.state != CompetitionState.REGISTRATION) {
            revert InvalidState(d.state, "PUBLISHED|REGISTRATION");
        }
        if (d.opponent != address(0)) revert InvalidParams("opponent joined");
        if (block.timestamp < d.registrationEndsAt) revert InvalidParams("too early");
        d.state = CompetitionState.CANCELLED;
        emit DuelCancelled(id);
    }

    function startDuel(uint256 id) external inState(id, CompetitionState.READY) {
        Duel storage d = _duels[id];
        if (block.timestamp < d.startsAt) revert InvalidParams("too early");
        d.state = CompetitionState.ACTIVE;
        emit DuelStarted(id, d.startsAt, d.endedAt);
    }

    function beginSettlement(uint256 id) external inState(id, CompetitionState.ACTIVE) {
        Duel storage d = _duels[id];
        if (block.timestamp < d.endedAt) revert InvalidParams("not ended");
        d.state = CompetitionState.SETTLING;
        emit DuelSettlementBegan(id);
    }

    function pauseDuel(uint256 id) external onlyRole(PAUSER_ROLE) {
        Duel storage d = _duels[id];
        CompetitionState s = d.state;
        if (
            s == CompetitionState.FINALIZED || s == CompetitionState.CANCELLED || s == CompetitionState.INVALIDATED
                || s == CompetitionState.PAUSED
        ) revert InvalidState(s, "pausable");
        d.pausedFrom = s;
        d.state = CompetitionState.PAUSED;
        emit DuelPaused(id, s);
    }

    function resumeDuel(uint256 id) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Duel storage d = _duels[id];
        if (d.state != CompetitionState.PAUSED) revert InvalidState(d.state, "PAUSED");
        CompetitionState restored = d.pausedFrom;
        d.pausedFrom = CompetitionState.DRAFT;
        d.state = restored;
        emit DuelResumed(id, restored);
    }

    function markProposed(
        uint256 id,
        bytes32 resultHash,
        bytes32 evidenceHash,
        bytes32 merkleRoot,
        bytes32 payoutHash,
        uint64 disputeEndsAt
    ) external onlyRole(SETTLEMENT_ROLE) {
        Duel storage d = _duels[id];
        bool settling = d.state == CompetitionState.SETTLING;
        bool replacing = d.state == CompetitionState.DISPUTE_WINDOW && d.overturned;
        if (!settling && !replacing) revert InvalidState(d.state, "SETTLING|OVERTURNED");
        d.resultHash = resultHash;
        d.evidenceHash = evidenceHash;
        d.merkleRoot = merkleRoot;
        d.payoutHash = payoutHash;
        d.disputeEndsAt = disputeEndsAt;
        d.disputeOpen = false;
        d.upheldEarly = false;
        d.overturned = false;
        d.state = CompetitionState.DISPUTE_WINDOW;
        emit DuelResultProposed(id, resultHash, evidenceHash, merkleRoot, payoutHash, disputeEndsAt);
    }

    function markFinalized(uint256 id) external onlyRole(SETTLEMENT_ROLE) {
        Duel storage d = _duels[id];
        if (d.state != CompetitionState.DISPUTE_WINDOW) revert InvalidState(d.state, "DISPUTE_WINDOW");
        if (d.disputeOpen) revert InvalidParams("dispute open");
        if (block.timestamp < d.disputeEndsAt && !d.upheldEarly) revert InvalidParams("dispute window open");
        d.state = CompetitionState.FINALIZED;
        emit DuelFinalized(id);
    }

    function markInvalidated(uint256 id) external onlyRole(SETTLEMENT_ROLE) {
        Duel storage d = _duels[id];
        CompetitionState s = d.state;
        if (
            s == CompetitionState.FINALIZED || s == CompetitionState.CANCELLED || s == CompetitionState.INVALIDATED
                || s == CompetitionState.PAUSED
        ) revert InvalidState(s, "invalidatable");
        d.state = CompetitionState.INVALIDATED;
        emit DuelInvalidated(id);
    }

    function markDisputed(uint256 id) external onlyRole(DISPUTE_ROLE) {
        Duel storage d = _duels[id];
        if (d.state != CompetitionState.DISPUTE_WINDOW) revert InvalidState(d.state, "DISPUTE_WINDOW");
        if (block.timestamp >= d.disputeEndsAt) revert InvalidParams("window closed");
        if (d.disputeOpen) revert InvalidParams("already disputed");
        d.disputeOpen = true;
        emit DuelDisputed(id, msg.sender);
    }

    /// @param ruling 0 = UPHOLD, 1 = OVERTURN, 2 = INVALIDATE
    function markDisputeResolved(uint256 id, uint8 ruling) external onlyRole(DISPUTE_ROLE) {
        Duel storage d = _duels[id];
        if (d.state != CompetitionState.DISPUTE_WINDOW) revert InvalidState(d.state, "DISPUTE_WINDOW");
        if (!d.disputeOpen) revert InvalidParams("no open dispute");
        if (ruling > 2) revert InvalidParams("ruling");
        d.disputeOpen = false;
        if (ruling == 0) {
            d.upheldEarly = true;
        } else if (ruling == 1) {
            d.overturned = true;
        } else {
            d.state = CompetitionState.INVALIDATED;
            emit DuelInvalidated(id);
        }
        emit DuelDisputeResolved(id, ruling);
    }

    function getDuel(uint256 id) external view returns (Duel memory) {
        return _duels[id];
    }

    function exists(uint256 id) external view returns (bool) {
        return _duels[id].id != 0;
    }

    function stateOf(uint256 id) external view returns (CompetitionState) {
        return _duels[id].state;
    }

    function isParticipant(uint256 id, address account) external view returns (bool) {
        Duel storage d = _duels[id];
        return account != address(0) && (account == d.creator || account == d.opponent);
    }
}
