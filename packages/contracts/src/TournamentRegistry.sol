// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {CompetitionState} from "./libraries/CompetitionState.sol";

/// @notice On-chain tournament anchor: metadata, roster root, bracket root and attested finalization.
/// @dev Individual matches are DuelRegistry competitions linked off-chain; detailed bracket progression is
///      committed as hashes so it remains independently auditable.
contract TournamentRegistry is AccessControl {
    bytes32 public constant FACTORY_ROLE = keccak256("FACTORY_ROLE");
    bytes32 public constant ATTESTOR_ROLE = keccak256("ATTESTOR_ROLE");
    bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");

    struct TournamentParams {
        bytes32 clientRef;
        bytes32 rulesetHash;
        string rulesetUri;
        string title;
        string format;
        uint64 startsAt;
        uint32 maxParticipants;
    }

    struct Tournament {
        uint256 id;
        bytes32 clientRef;
        address organizer;
        string title;
        string format;
        bytes32 rulesetHash;
        uint64 startsAt;
        uint32 maxParticipants;
        CompetitionState state;
        bytes32 rosterHash;
        bytes32 bracketHash;
        bytes32 resultHash;
        address winner;
    }

    uint256 public nextTournamentId;
    mapping(uint256 => Tournament) private _tournaments;
    mapping(bytes32 => uint256) public tournamentIdByClientRef;

    event TournamentCreated(uint256 indexed tournamentId, bytes32 indexed clientRef, address indexed organizer, string title, string format);
    event RegistrationOpened(uint256 indexed tournamentId);
    event RosterLocked(uint256 indexed tournamentId, bytes32 rosterHash);
    event BracketCommitted(uint256 indexed tournamentId, bytes32 bracketHash);
    event TournamentStarted(uint256 indexed tournamentId);
    event TournamentFinalized(uint256 indexed tournamentId, address indexed winner, bytes32 resultHash);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function createTournament(TournamentParams calldata p, address organizer) external onlyRole(FACTORY_ROLE) returns (uint256 id) {
        require(organizer != address(0), "organizer=0");
        require(p.maxParticipants >= 4 && p.maxParticipants <= 64, "participants");
        require(p.startsAt > block.timestamp, "start");
        require(tournamentIdByClientRef[p.clientRef] == 0, "duplicate ref");
        id = ++nextTournamentId;
        tournamentIdByClientRef[p.clientRef] = id;
        _tournaments[id] = Tournament({
            id: id,
            clientRef: p.clientRef,
            organizer: organizer,
            title: p.title,
            format: p.format,
            rulesetHash: p.rulesetHash,
            startsAt: p.startsAt,
            maxParticipants: p.maxParticipants,
            state: CompetitionState.PUBLISHED,
            rosterHash: bytes32(0),
            bracketHash: bytes32(0),
            resultHash: bytes32(0),
            winner: address(0)
        });
        emit TournamentCreated(id, p.clientRef, organizer, p.title, p.format);
    }

    function openRegistration(uint256 id) external {
        Tournament storage t = _tournaments[id];
        require(t.id != 0 && t.state == CompetitionState.PUBLISHED, "state");
        require(msg.sender == t.organizer || hasRole(KEEPER_ROLE, msg.sender), "organizer");
        t.state = CompetitionState.REGISTRATION;
        emit RegistrationOpened(id);
    }

    function lockRoster(uint256 id, bytes32 rosterHash) external {
        Tournament storage t = _tournaments[id];
        require(t.id != 0 && t.state == CompetitionState.REGISTRATION, "state");
        require(msg.sender == t.organizer || hasRole(KEEPER_ROLE, msg.sender), "organizer");
        require(rosterHash != bytes32(0), "roster=0");
        t.rosterHash = rosterHash;
        t.state = CompetitionState.READY;
        emit RosterLocked(id, rosterHash);
    }

    function commitBracket(uint256 id, bytes32 bracketHash) external {
        Tournament storage t = _tournaments[id];
        require(t.id != 0 && (t.state == CompetitionState.READY || t.state == CompetitionState.REGISTRATION), "state");
        require(msg.sender == t.organizer || hasRole(KEEPER_ROLE, msg.sender), "organizer");
        require(bracketHash != bytes32(0), "bracket=0");
        t.bracketHash = bracketHash;
        emit BracketCommitted(id, bracketHash);
    }

    function startTournament(uint256 id) external {
        Tournament storage t = _tournaments[id];
        require(t.id != 0 && t.state == CompetitionState.READY, "state");
        require(block.timestamp >= t.startsAt, "too early");
        require(t.bracketHash != bytes32(0), "no bracket");
        t.state = CompetitionState.ACTIVE;
        emit TournamentStarted(id);
    }

    function finalizeTournament(uint256 id, address winner, bytes32 resultHash) external onlyRole(ATTESTOR_ROLE) {
        Tournament storage t = _tournaments[id];
        require(t.id != 0 && t.state == CompetitionState.ACTIVE, "state");
        require(winner != address(0) && resultHash != bytes32(0), "bad final");
        t.winner = winner;
        t.resultHash = resultHash;
        t.state = CompetitionState.FINALIZED;
        emit TournamentFinalized(id, winner, resultHash);
    }

    function getTournament(uint256 id) external view returns (Tournament memory) {
        return _tournaments[id];
    }
}
