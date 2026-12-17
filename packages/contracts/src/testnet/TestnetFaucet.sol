// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

interface ITestnetMintable {
    function mint(address to, uint256 amount) external;
}

/// @notice Per-address cooldown faucet for tUSDC. Deployable on local Anvil and Elysium testnet only.
contract TestnetFaucet is AccessControl {
    ITestnetMintable public immutable token;
    uint256 public dripAmount;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastClaimAt;

    event FaucetClaimed(address indexed to, uint256 amount, uint256 timestamp);

    constructor(address admin, ITestnetMintable token_, uint256 dripAmount_, uint256 cooldownSeconds_) {
        require(admin != address(0) && address(token_) != address(0), "zero address");
        require(block.chainid == 31337 || block.chainid == 99801, "testnet only");
        require(cooldownSeconds_ >= 60, "cooldown");
        token = token_;
        dripAmount = dripAmount_;
        cooldownSeconds = cooldownSeconds_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function setDrip(uint256 newDrip) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(newDrip > 0, "drip=0");
        dripAmount = newDrip;
    }

    function claim() external {
        _claimFor(msg.sender);
    }

    function claimFor(address to) external {
        require(to != address(0), "to=0");
        _claimFor(to);
    }

    function _claimFor(address to) private {
        uint256 last = lastClaimAt[to];
        require(last == 0 || block.timestamp >= last + cooldownSeconds, "cooldown");
        lastClaimAt[to] = block.timestamp;
        token.mint(to, dripAmount);
        emit FaucetClaimed(to, dripAmount, block.timestamp);
    }
}
