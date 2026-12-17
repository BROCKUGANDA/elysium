// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Season metadata and attested points roots.
contract SeasonManager is AccessControl {
    bytes32 public constant ATTESTOR_ROLE = keccak256("ATTESTOR_ROLE");

    struct Season {
        uint256 id;
        string name;
        uint64 startsAt;
        uint64 endsAt;
        bytes32 pointsRoot;
        bool finalized;
    }

    uint256 public nextSeasonId;
    mapping(uint256 => Season) private _seasons;

    event SeasonCreated(uint256 indexed seasonId, string name, uint64 startsAt, uint64 endsAt);
    event SeasonFinalized(uint256 indexed seasonId, bytes32 pointsRoot);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function createSeason(string calldata name, uint64 startsAt, uint64 endsAt) external onlyRole(DEFAULT_ADMIN_ROLE) returns (uint256 id) {
        require(startsAt < endsAt, "window");
        id = ++nextSeasonId;
        _seasons[id] = Season({id: id, name: name, startsAt: startsAt, endsAt: endsAt, pointsRoot: bytes32(0), finalized: false});
        emit SeasonCreated(id, name, startsAt, endsAt);
    }

    function finalizeSeason(uint256 seasonId, bytes32 pointsRoot) external onlyRole(ATTESTOR_ROLE) {
        Season storage season = _seasons[seasonId];
        require(season.id != 0, "not found");
        require(!season.finalized, "finalized");
        require(pointsRoot != bytes32(0), "root=0");
        season.pointsRoot = pointsRoot;
        season.finalized = true;
        emit SeasonFinalized(seasonId, pointsRoot);
    }

    function getSeason(uint256 seasonId) external view returns (Season memory) {
        return _seasons[seasonId];
    }
}
