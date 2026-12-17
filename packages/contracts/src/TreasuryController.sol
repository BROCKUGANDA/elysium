// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Protocol fee vault. Only accumulated fees can be withdrawn, and only to the immutable treasury recipient.
contract TreasuryController is AccessControl {
    using SafeERC20 for IERC20;

    bytes32 public constant TREASURER_ROLE = keccak256("TREASURER_ROLE");
    bytes32 public constant ESCROW_ROLE = keccak256("ESCROW_ROLE");

    address public immutable treasuryRecipient;
    mapping(address => uint256) public feesAccrued;

    event FeeRecorded(address indexed token, uint256 amount);
    event TreasuryWithdrawal(address indexed token, address indexed to, uint256 amount, address indexed by);

    constructor(address admin, address recipient) {
        require(admin != address(0) && recipient != address(0), "zero address");
        treasuryRecipient = recipient;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(TREASURER_ROLE, admin);
    }

    function recordFee(address token, uint256 amount) external onlyRole(ESCROW_ROLE) {
        feesAccrued[token] += amount;
        emit FeeRecorded(token, amount);
    }

    function withdraw(address token, uint256 amount) external onlyRole(TREASURER_ROLE) {
        require(amount > 0, "amount=0");
        require(feesAccrued[token] >= amount, "fee balance");
        feesAccrued[token] -= amount;
        IERC20(token).safeTransfer(treasuryRecipient, amount);
        emit TreasuryWithdrawal(token, treasuryRecipient, amount, msg.sender);
    }
}
