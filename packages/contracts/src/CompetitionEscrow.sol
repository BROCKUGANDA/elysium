// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface ITreasuryFeeRecorder {
    function recordFee(address token, uint256 amount) external;
}

/// @notice Holds all participant stakes, sponsor funds and pull-payment liabilities.
/// @dev There is no sweep or arbitrary admin transfer. Roles are limited to internal accounting contracts.
contract CompetitionEscrow is AccessControl {
    using SafeERC20 for IERC20;

    bytes32 public constant ENTRY_ROLE = keccak256("ENTRY_ROLE");
    bytes32 public constant SPONSOR_ROLE = keccak256("SPONSOR_ROLE");
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");
    bytes32 public constant DISTRIBUTION_ROLE = keccak256("DISTRIBUTION_ROLE");

    mapping(uint256 => uint256) public liabilityOf;
    mapping(uint256 => address) public tokenOf;
    mapping(address => uint256) public totalLiabilityByToken;

    event EntryCredited(uint256 indexed competitionId, address indexed token, address indexed from, uint256 amount);
    event SponsorCredited(uint256 indexed competitionId, address indexed token, address indexed from, uint256 amount);
    event FeeReleased(uint256 indexed competitionId, address indexed token, uint256 amount);
    event PayoutReleased(uint256 indexed competitionId, address indexed token, address indexed to, uint256 amount);
    event RefundReleased(uint256 indexed competitionId, address indexed token, address indexed to, uint256 amount);

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _pullAndCredit(uint256 competitionId, address token, address from, uint256 amount) private {
        require(token != address(0) && from != address(0), "zero address");
        require(amount > 0, "amount=0");
        if (tokenOf[competitionId] == address(0)) {
            tokenOf[competitionId] = token;
        } else {
            require(tokenOf[competitionId] == token, "token mismatch");
        }
        IERC20 erc20 = IERC20(token);
        uint256 before = erc20.balanceOf(address(this));
        erc20.safeTransferFrom(from, address(this), amount);
        require(erc20.balanceOf(address(this)) - before == amount, "fee-on-transfer unsupported");
        liabilityOf[competitionId] += amount;
        totalLiabilityByToken[token] += amount;
    }

    function creditEntry(uint256 competitionId, address token, address from, uint256 amount) external onlyRole(ENTRY_ROLE) {
        _pullAndCredit(competitionId, token, from, amount);
        emit EntryCredited(competitionId, token, from, amount);
    }

    function creditSponsor(uint256 competitionId, address token, address from, uint256 amount) external onlyRole(SPONSOR_ROLE) {
        _pullAndCredit(competitionId, token, from, amount);
        emit SponsorCredited(competitionId, token, from, amount);
    }

    function allocateFee(uint256 competitionId, address token, uint256 amount, address treasury) external onlyRole(SETTLEMENT_ROLE) {
        require(tokenOf[competitionId] == token, "token mismatch");
        if (amount > 0) {
            require(liabilityOf[competitionId] >= amount, "liability");
            liabilityOf[competitionId] -= amount;
            totalLiabilityByToken[token] -= amount;
            if (treasury != address(0)) {
                ITreasuryFeeRecorder(treasury).recordFee(token, amount);
                IERC20(token).safeTransfer(treasury, amount);
            } else {
                IERC20(token).safeTransfer(address(0xdead), amount);
            }
            emit FeeReleased(competitionId, token, amount);
        }
    }

    function releasePayout(uint256 competitionId, address token, address to, uint256 amount) external onlyRole(DISTRIBUTION_ROLE) {
        require(to != address(0), "to=0");
        require(amount > 0, "amount=0");
        require(tokenOf[competitionId] == token, "token mismatch");
        require(liabilityOf[competitionId] >= amount, "liability");
        liabilityOf[competitionId] -= amount;
        totalLiabilityByToken[token] -= amount;
        IERC20(token).safeTransfer(to, amount);
        emit PayoutReleased(competitionId, token, to, amount);
    }

    function releaseRefund(uint256 competitionId, address token, address to, uint256 amount) external onlyRole(DISTRIBUTION_ROLE) {
        require(to != address(0), "to=0");
        require(amount > 0, "amount=0");
        require(tokenOf[competitionId] == token, "token mismatch");
        require(liabilityOf[competitionId] >= amount, "liability");
        liabilityOf[competitionId] -= amount;
        totalLiabilityByToken[token] -= amount;
        IERC20(token).safeTransfer(to, amount);
        emit RefundReleased(competitionId, token, to, amount);
    }
}
