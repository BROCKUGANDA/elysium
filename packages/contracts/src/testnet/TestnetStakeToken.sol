// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Testnet-only stake token (tUSDC, 6 decimals). Never deployed on mainnet.
contract TestnetStakeToken is ERC20, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    constructor(address admin) ERC20("Elysium Test USD", "tUSDC") {
        require(admin != address(0), "admin=0");
        require(block.chainid == 31337 || block.chainid == 99801, "testnet only");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        require(to != address(0), "to=0");
        _mint(to, amount);
    }
}
