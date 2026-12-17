// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @notice Verifies threshold EIP-712 result attestations from authorized signers.
contract PerformanceAttestation is AccessControl, EIP712 {
    using ECDSA for bytes32;

    bytes32 public constant RESULT_TYPEHASH = keccak256(
        "ResultAttestation(uint256 competitionId,bytes32 resultHash,bytes32 evidenceHash,bytes32 merkleRoot,bytes32 payoutHash,uint64 deadline)"
    );

    struct ResultAttestation {
        uint256 competitionId;
        bytes32 resultHash;
        bytes32 evidenceHash;
        bytes32 merkleRoot;
        bytes32 payoutHash;
        uint64 deadline;
    }

    mapping(address => bool) public authorizedSigner;
    uint256 public signerCount;
    uint256 public threshold;

    event SignerUpdated(address indexed signer, bool authorized);
    event ThresholdUpdated(uint256 threshold);

    constructor(address admin, address[] memory signers, uint256 threshold_) EIP712("Elysium", "1") {
        require(admin != address(0), "admin=0");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        for (uint256 i = 0; i < signers.length; i++) {
            _setSigner(signers[i], true);
        }
        require(threshold_ > 0 && threshold_ <= signerCount, "bad threshold");
        threshold = threshold_;
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function setSigner(address signer, bool authorized) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(signer != address(0), "signer=0");
        if (authorizedSigner[signer] == authorized) return;
        _setSigner(signer, authorized);
        require(signerCount >= threshold, "threshold > signers");
    }

    function setThreshold(uint256 newThreshold) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(newThreshold > 0 && newThreshold <= signerCount, "bad threshold");
        threshold = newThreshold;
        emit ThresholdUpdated(newThreshold);
    }

    function _setSigner(address signer, bool authorized) private {
        authorizedSigner[signer] = authorized;
        if (authorized) {
            signerCount += 1;
        } else {
            signerCount -= 1;
        }
        emit SignerUpdated(signer, authorized);
    }

    function hashAttestation(ResultAttestation calldata attestation) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                RESULT_TYPEHASH,
                attestation.competitionId,
                attestation.resultHash,
                attestation.evidenceHash,
                attestation.merkleRoot,
                attestation.payoutHash,
                attestation.deadline
            )
        );
        return _hashTypedDataV4(structHash);
    }

    function recover(ResultAttestation calldata attestation, bytes calldata signature) external view returns (address) {
        return hashAttestation(attestation).recover(signature);
    }

    function verifySignatures(ResultAttestation calldata attestation, bytes[] calldata signatures) external view returns (bool) {
        if (attestation.deadline < block.timestamp) return false;
        if (signatures.length < threshold) return false;
        bytes32 digest = hashAttestation(attestation);
        address[] memory seen = new address[](signatures.length);
        uint256 valid = 0;
        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = digest.recover(signatures[i]);
            if (!authorizedSigner[signer]) continue;
            bool duplicate = false;
            for (uint256 j = 0; j < valid; j++) {
                if (seen[j] == signer) {
                    duplicate = true;
                    break;
                }
            }
            if (duplicate) continue;
            seen[valid] = signer;
            valid += 1;
        }
        return valid >= threshold;
    }
}
