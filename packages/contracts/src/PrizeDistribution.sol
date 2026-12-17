// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CompetitionEscrow} from "./CompetitionEscrow.sol";

/// @notice Pull-based prize and refund claims backed by CompetitionEscrow liabilities.
contract PrizeDistribution is AccessControl, ReentrancyGuard {
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");

    CompetitionEscrow public immutable escrow;

    mapping(uint256 => mapping(address => uint256)) public claimable;
    mapping(uint256 => mapping(address => uint256)) public refundable;
    mapping(uint256 => address) public tokenOfCompetition;
    mapping(uint256 => bool) public prizeAllocated;
    mapping(uint256 => bool) public refundAllocated;

    event PrizeAllocated(uint256 indexed competitionId, address indexed token, address indexed beneficiary, uint256 amount);
    event RefundAllocated(uint256 indexed competitionId, address indexed token, address indexed beneficiary, uint256 amount);
    event RewardClaimed(uint256 indexed competitionId, address indexed beneficiary, uint256 amount);
    event RefundClaimed(uint256 indexed competitionId, address indexed beneficiary, uint256 amount);

    constructor(address admin, CompetitionEscrow escrow_) {
        require(admin != address(0) && address(escrow_) != address(0), "zero address");
        escrow = escrow_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function allocatePrize(uint256 competitionId, address token, address[] calldata beneficiaries, uint256[] calldata amounts)
        external
        onlyRole(SETTLEMENT_ROLE)
    {
        require(!prizeAllocated[competitionId], "already allocated");
        require(beneficiaries.length == amounts.length, "length");
        _setToken(competitionId, token);
        prizeAllocated[competitionId] = true;
        for (uint256 i = 0; i < beneficiaries.length; i++) {
            address beneficiary = beneficiaries[i];
            require(beneficiary != address(0), "beneficiary=0");
            require(amounts[i] > 0, "amount=0");
            claimable[competitionId][beneficiary] += amounts[i];
            emit PrizeAllocated(competitionId, token, beneficiary, amounts[i]);
        }
    }

    function allocateRefund(uint256 competitionId, address token, address beneficiary, uint256 amount) external onlyRole(SETTLEMENT_ROLE) {
        require(!refundAllocated[competitionId], "refunds allocated");
        require(beneficiary != address(0) && amount > 0, "bad refund");
        _setToken(competitionId, token);
        refundable[competitionId][beneficiary] += amount;
        emit RefundAllocated(competitionId, token, beneficiary, amount);
    }

    function markRefundsAllocated(uint256 competitionId) external onlyRole(SETTLEMENT_ROLE) {
        refundAllocated[competitionId] = true;
    }

    function claim(uint256 competitionId) external nonReentrant {
        uint256 amount = claimable[competitionId][msg.sender];
        require(amount > 0, "nothing to claim");
        address token = tokenOfCompetition[competitionId];
        claimable[competitionId][msg.sender] = 0;
        escrow.releasePayout(competitionId, token, msg.sender, amount);
        emit RewardClaimed(competitionId, msg.sender, amount);
    }

    function claimRefund(uint256 competitionId) external nonReentrant {
        uint256 amount = refundable[competitionId][msg.sender];
        require(amount > 0, "nothing to refund");
        address token = tokenOfCompetition[competitionId];
        refundable[competitionId][msg.sender] = 0;
        escrow.releaseRefund(competitionId, token, msg.sender, amount);
        emit RefundClaimed(competitionId, msg.sender, amount);
    }

    function _setToken(uint256 competitionId, address token) private {
        require(token != address(0), "token=0");
        if (tokenOfCompetition[competitionId] == address(0)) {
            tokenOfCompetition[competitionId] = token;
        } else {
            require(tokenOfCompetition[competitionId] == token, "token mismatch");
        }
    }
}
