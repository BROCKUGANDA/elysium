// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {CompetitionEscrow} from "./CompetitionEscrow.sol";

/// @notice Sponsor funds flow into CompetitionEscrow and are tracked per competition for refunds or prizes.
contract SponsorVault is AccessControl {
    using SafeERC20 for IERC20;

    CompetitionEscrow public immutable escrow;

    mapping(uint256 => uint256) public sponsorTotal;
    mapping(uint256 => address[]) private _sponsors;
    mapping(uint256 => mapping(address => uint256)) public sponsorAmount;
    mapping(uint256 => mapping(address => bool)) private _seen;

    event SponsorContribution(uint256 indexed competitionId, address indexed sponsor, address indexed token, uint256 amount);

    constructor(address admin, CompetitionEscrow escrow_) {
        require(admin != address(0) && address(escrow_) != address(0), "zero address");
        escrow = escrow_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function sponsor(uint256 competitionId, address token, uint256 amount) external {
        require(amount > 0, "amount=0");
        escrow.creditSponsor(competitionId, token, msg.sender, amount);
        if (!_seen[competitionId][msg.sender]) {
            _seen[competitionId][msg.sender] = true;
            _sponsors[competitionId].push(msg.sender);
        }
        sponsorAmount[competitionId][msg.sender] += amount;
        sponsorTotal[competitionId] += amount;
        emit SponsorContribution(competitionId, msg.sender, token, amount);
    }

    function getSponsors(uint256 competitionId) external view returns (address[] memory sponsors, uint256[] memory amounts) {
        sponsors = _sponsors[competitionId];
        amounts = new uint256[](sponsors.length);
        for (uint256 i = 0; i < sponsors.length; i++) {
            amounts[i] = sponsorAmount[competitionId][sponsors[i]];
        }
    }
}
