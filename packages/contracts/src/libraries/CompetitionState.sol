// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Competition lifecycle states. Enum order is mirrored by @elysium/shared.
enum CompetitionState {
    DRAFT,
    PUBLISHED,
    REGISTRATION,
    READY,
    ACTIVE,
    SETTLING,
    DISPUTE_WINDOW,
    FINALIZED,
    CANCELLED,
    PAUSED,
    INVALIDATED
}
