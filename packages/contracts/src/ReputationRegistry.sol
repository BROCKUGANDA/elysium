// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Idempotent on-chain anchors for trader rating updates.
contract ReputationRegistry is AccessControl {
    bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");

    struct Record {
        uint8 rank;
        int256 ratingDelta;
        uint256 newRating;
        uint64 recordedAt;
    }

    mapping(uint256 => mapping(address => Record)) private _records;
    mapping(uint256 => mapping(address => bool)) public recorded;

    event ReputationRecorded(uint256 indexed competitionId, address indexed participant, uint8 rank, int256 ratingDelta, uint256 newRating);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function recordResult(uint256 competitionId, address participant, uint8 rank, int256 ratingDelta, uint256 newRating)
        external
        onlyRole(KEEPER_ROLE)
    {
        require(participant != address(0), "participant=0");
        require(!recorded[competitionId][participant], "already recorded");
        recorded[competitionId][participant] = true;
        _records[competitionId][participant] = Record({
            rank: rank,
            ratingDelta: ratingDelta,
            newRating: newRating,
            recordedAt: uint64(block.timestamp)
        });
        emit ReputationRecorded(competitionId, participant, rank, ratingDelta, newRating);
    }

    function getRecord(uint256 competitionId, address participant) external view returns (Record memory) {
        return _records[competitionId][participant];
    }
}
