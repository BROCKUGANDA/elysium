// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Immutable ruleset hash registry. Once a hash is registered its URI cannot change.
contract RulesetRegistry is AccessControl {
    bytes32 public constant FACTORY_ROLE = keccak256("FACTORY_ROLE");

    mapping(bytes32 => string) private _rulesetUri;
    mapping(bytes32 => bool) private _registered;

    event RulesetRegistered(bytes32 indexed rulesetHash, string uri);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function registerIfAbsent(bytes32 rulesetHash, string calldata uri) external onlyRole(FACTORY_ROLE) {
        require(rulesetHash != bytes32(0), "hash=0");
        if (_registered[rulesetHash]) {
            require(keccak256(bytes(_rulesetUri[rulesetHash])) == keccak256(bytes(uri)), "ruleset conflict");
            return;
        }
        _registered[rulesetHash] = true;
        _rulesetUri[rulesetHash] = uri;
        emit RulesetRegistered(rulesetHash, uri);
    }

    function isRegistered(bytes32 rulesetHash) external view returns (bool) {
        return _registered[rulesetHash];
    }

    function rulesetUri(bytes32 rulesetHash) external view returns (string memory) {
        return _rulesetUri[rulesetHash];
    }
}
