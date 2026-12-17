// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {DuelRegistry} from "./DuelRegistry.sol";
import {TournamentRegistry} from "./TournamentRegistry.sol";
import {RulesetRegistry} from "./RulesetRegistry.sol";
import {EmergencyPauseController} from "./EmergencyPauseController.sol";

/// @notice Single creation entry for competitions and tournaments. Mainnet chain ID is refused in this build.
contract ElysiumCompetitionFactory is AccessControl {
    DuelRegistry public immutable duelRegistry;
    TournamentRegistry public immutable tournamentRegistry;
    RulesetRegistry public immutable rulesetRegistry;
    EmergencyPauseController public immutable pauseController;

    event DuelCreatedViaFactory(uint256 indexed competitionId, address indexed creator);
    event TournamentCreatedViaFactory(uint256 indexed tournamentId, address indexed organizer);

    constructor(
        address admin,
        DuelRegistry duelRegistry_,
        TournamentRegistry tournamentRegistry_,
        RulesetRegistry rulesetRegistry_,
        EmergencyPauseController pauseController_
    ) {
        require(
            admin != address(0) && address(duelRegistry_) != address(0) && address(tournamentRegistry_) != address(0)
                && address(rulesetRegistry_) != address(0) && address(pauseController_) != address(0),
            "zero address"
        );
        require(block.chainid != 99901, "mainnet disabled");
        duelRegistry = duelRegistry_;
        tournamentRegistry = tournamentRegistry_;
        rulesetRegistry = rulesetRegistry_;
        pauseController = pauseController_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function createDuel(DuelRegistry.DuelParams calldata p) external returns (uint256 id) {
        require(!pauseController.isPaused(pauseController.ACTION_CREATE_DUEL()), "protocol paused");
        rulesetRegistry.registerIfAbsent(p.rulesetHash, p.rulesetUri);
        id = duelRegistry.createDuel(p, msg.sender);
        emit DuelCreatedViaFactory(id, msg.sender);
    }

    function createTournament(TournamentRegistry.TournamentParams calldata p) external returns (uint256 id) {
        require(!pauseController.isPaused(pauseController.ACTION_CREATE_TOURNAMENT()), "protocol paused");
        rulesetRegistry.registerIfAbsent(p.rulesetHash, p.rulesetUri);
        id = tournamentRegistry.createTournament(p, msg.sender);
        emit TournamentCreatedViaFactory(id, msg.sender);
    }
}
