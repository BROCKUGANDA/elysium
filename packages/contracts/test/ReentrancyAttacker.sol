// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IReentryTarget {
    function reenter(bytes calldata data) external;
}

interface IClaimable {
    function claim(uint256 competitionId) external;
}

/// @dev Malicious ERC20 that calls a hook contract during transfers to attempt claim reentrancy.
contract ReentrantToken {
    string public constant name = "Reentrant Token";
    string public constant symbol = "REENT";
    uint8 public constant decimals = 6;

    address public hookTarget;
    bytes public hookData;
    bool public hookEnabled;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function setHook(address target, bytes calldata data, bool enabled) external {
        hookTarget = target;
        hookData = data;
        hookEnabled = enabled;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - amount;
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) private {
        require(balanceOf[from] >= amount, "balance");
        if (hookEnabled && hookTarget != address(0) && to != address(0)) {
            hookEnabled = false;
            IReentryTarget(hookTarget).reenter(hookData);
            hookEnabled = true;
        }
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

/// @dev Beneficiary contract that executes the first claim and records a reentrant second attempt.
contract ReentrancyAttacker is IReentryTarget {
    IClaimable public prizeDistribution;
    uint256 public competitionId;
    uint256 public reentryAttempts;
    bool public reentryReverted;

    constructor(IClaimable prizeDistribution_, uint256 competitionId_) {
        prizeDistribution = prizeDistribution_;
        competitionId = competitionId_;
    }

    function attack() external {
        prizeDistribution.claim(competitionId);
    }

    function reenter(bytes calldata data) external override {
        uint256 id = abi.decode(data, (uint256));
        reentryAttempts += 1;
        try prizeDistribution.claim(id) {
            reentryReverted = false;
        } catch {
            reentryReverted = true;
        }
    }
}
