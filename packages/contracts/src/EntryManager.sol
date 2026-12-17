// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {CompetitionEscrow} from "./CompetitionEscrow.sol";

/// @notice Pulls participant stakes directly into CompetitionEscrow and records per-competition entries.
contract EntryManager is AccessControl {
    bytes32 public constant ENTRY_ROLE = keccak256("ENTRY_ROLE");

    CompetitionEscrow public immutable escrow;

    mapping(uint256 => mapping(address => uint256)) public entryOf;
    mapping(uint256 => uint256) public totalEntries;
    mapping(uint256 => address) public tokenOf;
    mapping(uint256 => address[]) private _participants;
    mapping(uint256 => mapping(address => bool)) public hasEntered;

    event EntryLocked(uint256 indexed competitionId, address indexed token, address indexed payer, uint256 amount);

    constructor(address admin, CompetitionEscrow escrow_) {
        require(admin != address(0) && address(escrow_) != address(0), "zero address");
        escrow = escrow_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function lockEntry(uint256 competitionId, address token, address payer, uint256 amount) external onlyRole(ENTRY_ROLE) {
        require(payer != address(0), "payer=0");
        require(amount > 0, "amount=0");
        if (tokenOf[competitionId] == address(0)) {
            tokenOf[competitionId] = token;
        } else {
            require(tokenOf[competitionId] == token, "token mismatch");
        }
        escrow.creditEntry(competitionId, token, payer, amount);
        entryOf[competitionId][payer] += amount;
        totalEntries[competitionId] += amount;
        if (!hasEntered[competitionId][payer]) {
            hasEntered[competitionId][payer] = true;
            _participants[competitionId].push(payer);
        }
        emit EntryLocked(competitionId, token, payer, amount);
    }

    function participantsOf(uint256 competitionId) external view returns (address[] memory) {
        return _participants[competitionId];
    }
}
