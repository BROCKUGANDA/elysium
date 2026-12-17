// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @notice Append-only evidence commitments. Existing entries can never be modified or deleted.
contract EvidenceCommitment is AccessControl {
    bytes32 public constant SETTLEMENT_ROLE = keccak256("SETTLEMENT_ROLE");

    struct Commitment {
        bytes32 evidenceHash;
        bytes32 merkleRoot;
        string uri;
        uint64 committedAt;
        address committedBy;
    }

    mapping(uint256 => Commitment[]) private _commitments;

    event EvidenceCommitted(
        uint256 indexed competitionId,
        uint256 indexed index,
        bytes32 evidenceHash,
        bytes32 merkleRoot,
        string uri
    );

    constructor(address admin) {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function commit(uint256 competitionId, bytes32 evidenceHash, bytes32 merkleRoot, string calldata uri)
        external
        onlyRole(SETTLEMENT_ROLE)
    {
        require(evidenceHash != bytes32(0) && merkleRoot != bytes32(0), "hash=0");
        _commitments[competitionId].push(
            Commitment({
                evidenceHash: evidenceHash,
                merkleRoot: merkleRoot,
                uri: uri,
                committedAt: uint64(block.timestamp),
                committedBy: msg.sender
            })
        );
        emit EvidenceCommitted(competitionId, _commitments[competitionId].length - 1, evidenceHash, merkleRoot, uri);
    }

    function commitmentCount(uint256 competitionId) external view returns (uint256) {
        return _commitments[competitionId].length;
    }

    function getCommitment(uint256 competitionId, uint256 index) external view returns (Commitment memory) {
        return _commitments[competitionId][index];
    }

    function latest(uint256 competitionId) external view returns (Commitment memory) {
        uint256 length = _commitments[competitionId].length;
        require(length > 0, "no commitment");
        return _commitments[competitionId][length - 1];
    }
}
