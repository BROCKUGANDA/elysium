// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Holds tournament entry stakes and releases placement prizes or refunds.
/// @dev Deposits are user-callable for approved tokens; every release is role-gated.
/// There is no sweep or arbitrary admin transfer.
contract TournamentEscrow is AccessControl {
    using SafeERC20 for IERC20;

    bytes32 public constant DISTRIBUTION_ROLE = keccak256("DISTRIBUTION_ROLE");

    mapping(uint256 => uint256) public liabilityOf;
    mapping(uint256 => address) public tokenOf;
    mapping(address => uint256) public totalLiabilityByToken;
    mapping(address => bool) public approvedTokens;
    mapping(uint256 => mapping(address => uint256)) public depositedBy;

    event EntryDeposited(uint256 indexed tournamentId, address indexed token, address indexed from, uint256 amount);
    event PayoutReleased(uint256 indexed tournamentId, address indexed token, address indexed to, uint256 amount);
    event RefundReleased(uint256 indexed tournamentId, address indexed token, address indexed to, uint256 amount);
    event TokenApproved(address indexed token, bool approved);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function setTokenApproved(address token, bool approved) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(token != address(0), "token=0");
        approvedTokens[token] = approved;
        emit TokenApproved(token, approved);
    }

    /// @notice Credits an entry stake to a tournament. Any approved-token deposit is safe:
    /// funds are attributed to the tournament id and cannot be withdrawn by the depositor.
    function deposit(uint256 tournamentId, address token, uint256 amount) external {
        require(approvedTokens[token], "token not approved");
        require(amount > 0, "amount=0");
        if (tokenOf[tournamentId] == address(0)) {
            tokenOf[tournamentId] = token;
        } else {
            require(tokenOf[tournamentId] == token, "token mismatch");
        }
        IERC20 erc20 = IERC20(token);
        uint256 before = erc20.balanceOf(address(this));
        erc20.safeTransferFrom(msg.sender, address(this), amount);
        require(erc20.balanceOf(address(this)) - before == amount, "fee-on-transfer unsupported");
        liabilityOf[tournamentId] += amount;
        totalLiabilityByToken[token] += amount;
        depositedBy[tournamentId][msg.sender] += amount;
        emit EntryDeposited(tournamentId, token, msg.sender, amount);
    }

    function releasePayout(uint256 tournamentId, address token, address to, uint256 amount) external onlyRole(DISTRIBUTION_ROLE) {
        _release(tournamentId, token, to, amount);
        emit PayoutReleased(tournamentId, token, to, amount);
    }

    function releaseRefund(uint256 tournamentId, address token, address to, uint256 amount) external onlyRole(DISTRIBUTION_ROLE) {
        require(depositedBy[tournamentId][to] >= amount, "refund exceeds deposit");
        depositedBy[tournamentId][to] -= amount;
        _release(tournamentId, token, to, amount);
        emit RefundReleased(tournamentId, token, to, amount);
    }

    function _release(uint256 tournamentId, address token, address to, uint256 amount) private {
        require(to != address(0), "to=0");
        require(amount > 0, "amount=0");
        require(tokenOf[tournamentId] == token, "token mismatch");
        require(liabilityOf[tournamentId] >= amount, "liability");
        liabilityOf[tournamentId] -= amount;
        totalLiabilityByToken[token] -= amount;
        IERC20(token).safeTransfer(to, amount);
    }
}
