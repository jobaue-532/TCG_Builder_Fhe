pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract TcgBuilderFhe is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    error NotOwner();
    error NotProvider();
    error Paused();
    error CooldownActive();
    error BatchClosed();
    error BatchNotClosed();
    error InvalidCooldown();
    error ReplayDetected();
    error StateMismatch();
    error InvalidProof();
    error NotInitialized();

    address public owner;
    mapping(address => bool) public providers;
    bool public paused;
    uint256 public cooldownSeconds;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;

    uint256 public currentBatchId;
    mapping(uint256 => bool) public batchClosed;
    mapping(uint256 => uint256) public cardsInBatch;

    struct Card {
        euint32 attack;
        euint32 defense;
        euint32 cost;
        ebool isLegendary;
    }

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event Paused(address indexed account);
    event Unpaused(address indexed account);
    event CooldownSecondsChanged(uint256 oldCooldownSeconds, uint256 newCooldownSeconds);
    event BatchOpened(uint256 indexed batchId);
    event BatchClosed(uint256 indexed batchId);
    event CardSubmitted(address indexed provider, uint256 indexed batchId, uint256 cardIndex);
    event DecryptionRequested(uint256 indexed requestId, uint256 indexed batchId);
    event DecryptionCompleted(uint256 indexed requestId, uint256 indexed batchId, uint256 totalAttack, uint256 totalDefense, uint256 totalCost, uint256 legendaryCount);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!providers[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert Paused();
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        providers[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
        providers[provider] = false;
        emit ProviderRemoved(provider);
    }

    function setPaused(bool _paused) external onlyOwner {
        if (_paused) {
            paused = true;
            emit Paused(msg.sender);
        } else {
            paused = false;
            emit Unpaused(msg.sender);
        }
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        if (newCooldownSeconds == 0) revert InvalidCooldown();
        uint256 oldCooldownSeconds = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSecondsChanged(oldCooldownSeconds, newCooldownSeconds);
    }

    function openBatch() external onlyOwner whenNotPaused {
        currentBatchId++;
        batchClosed[currentBatchId] = false;
        cardsInBatch[currentBatchId] = 0;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch(uint256 batchId) external onlyOwner whenNotPaused {
        if (batchClosed[batchId]) revert BatchClosed();
        batchClosed[batchId] = true;
        emit BatchClosed(batchId);
    }

    function submitCard(
        euint32 attack,
        euint32 defense,
        euint32 cost,
        ebool isLegendary
    ) external onlyProvider whenNotPaused {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        if (batchClosed[currentBatchId]) revert BatchClosed();

        lastSubmissionTime[msg.sender] = block.timestamp;

        cardsInBatch[currentBatchId]++;

        emit CardSubmitted(msg.sender, currentBatchId, cardsInBatch[currentBatchId]);
        // Actual card data storage would be implemented here if needed.
        // For this example, we focus on the FHE logic and decryption workflow.
    }

    function requestBatchSummaryDecryption(uint256 batchId) external onlyOwner whenNotPaused {
        if (!batchClosed[batchId]) revert BatchNotClosed();
        if (cardsInBatch[batchId] == 0) revert NotInitialized(); // No cards to summarize

        if (block.timestamp < lastDecryptionRequestTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        lastDecryptionRequestTime[msg.sender] = block.timestamp;

        // Placeholder for actual FHE aggregation logic.
        // For this example, we'll use dummy ciphertexts.
        // In a real scenario, you would iterate over cards in the batch,
        // perform FHE operations (add, mul, etc.) to get encrypted sums/counts.
        euint32 dummyAttackSum = FHE.asEuint32(0); // Replace with actual FHE sum
        euint32 dummyDefenseSum = FHE.asEuint32(0); // Replace with actual FHE sum
        euint32 dummyCostSum = FHE.asEuint32(0); // Replace with actual FHE sum
        euint32 dummyLegendaryCount = FHE.asEuint32(0); // Replace with actual FHE count

        bytes32[] memory cts = new bytes32[](4);
        cts[0] = FHE.toBytes32(dummyAttackSum);
        cts[1] = FHE.toBytes32(dummyDefenseSum);
        cts[2] = FHE.toBytes32(dummyCostSum);
        cts[3] = FHE.toBytes32(dummyLegendaryCount);

        bytes32 stateHash = _hashCiphertexts(cts);

        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);
        decryptionContexts[requestId] = DecryptionContext(batchId, stateHash, false);

        emit DecryptionRequested(requestId, batchId);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) public {
        if (decryptionContexts[requestId].processed) revert ReplayDetected();
        // Security: Replay protection prevents processing the same decryption result multiple times.

        DecryptionContext memory ctx = decryptionContexts[requestId];
        bytes32 currentHash = _hashCiphertextsForVerification(ctx.batchId); // Rebuild hash from current state
        if (currentHash != ctx.stateHash) revert StateMismatch();
        // Security: State hash verification ensures that the contract state relevant to the decryption
        // request has not changed since the request was made. This prevents using stale decryption results.

        if (!FHE.checkSignatures(requestId, cleartexts, proof)) revert InvalidProof();
        // Security: Proof verification ensures the decryption result is authentic and correctly computed.

        (uint256 totalAttack, uint256 totalDefense, uint256 totalCost, uint256 legendaryCount) =
            abi.decode(cleartexts, (uint256, uint256, uint256, uint256));

        decryptionContexts[requestId].processed = true;
        emit DecryptionCompleted(requestId, ctx.batchId, totalAttack, totalDefense, totalCost, legendaryCount);
    }

    function _hashCiphertexts(bytes32[] memory cts) internal view returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _hashCiphertextsForVerification(uint256 batchId) internal view returns (bytes32) {
        // Placeholder: Rebuild the `cts` array that was used for the original request.
        // This MUST match the order and content of the `cts` array in `requestBatchSummaryDecryption`.
        // For this example, we use dummy values. In a real contract, you would reconstruct
        // the encrypted sums based on the current (potentially unchanged) state of the batch.
        euint32 dummyAttackSum = FHE.asEuint32(0);
        euint32 dummyDefenseSum = FHE.asEuint32(0);
        euint32 dummyCostSum = FHE.asEuint32(0);
        euint32 dummyLegendaryCount = FHE.asEuint32(0);

        bytes32[] memory cts = new bytes32[](4);
        cts[0] = FHE.toBytes32(dummyAttackSum);
        cts[1] = FHE.toBytes32(dummyDefenseSum);
        cts[2] = FHE.toBytes32(dummyCostSum);
        cts[3] = FHE.toBytes32(dummyLegendaryCount);

        return _hashCiphertexts(cts);
    }

    function _initIfNeeded(euint32 val) internal view {
        if (!FHE.isInitialized(val)) revert NotInitialized();
    }

    function _requireInitialized(euint32 val) internal view {
        if (!FHE.isInitialized(val)) revert NotInitialized();
    }
}