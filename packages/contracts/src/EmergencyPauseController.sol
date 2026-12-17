// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Central action pause switches. Claims and refunds are intentionally never pausable here.
contract EmergencyPauseController is AccessControl {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant ACTION_CREATE_DUEL = keccak256("CREATE_DUEL");
    bytes32 public constant ACTION_CREATE_TOURNAMENT = keccak256("CREATE_TOURNAMENT");
    bytes32 public constant ACTION_JOIN_DUEL = keccak256("JOIN_DUEL");
    bytes32 public constant ACTION_PROPOSE_RESULT = keccak256("PROPOSE_RESULT");

    mapping(bytes32 => bool) private _paused;

    event ActionPaused(bytes32 indexed action, address indexed by);
    event ActionUnpaused(bytes32 indexed action, address indexed by);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
    }

    function pause(bytes32 action) external onlyRole(PAUSER_ROLE) {
        _paused[action] = true;
        emit ActionPaused(action, msg.sender);
    }

    function unpause(bytes32 action) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _paused[action] = false;
        emit ActionUnpaused(action, msg.sender);
    }

    function isPaused(bytes32 action) external view returns (bool) {
        return _paused[action];
    }
}
