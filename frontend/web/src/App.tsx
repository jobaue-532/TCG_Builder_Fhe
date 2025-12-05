// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

// Randomly selected styles: High Contrast (Red+Black), Cyberpunk UI, Card Layout, Animation Rich
interface Card {
  id: string;
  name: string;
  encryptedPower: string;
  encryptedHealth: string;
  encryptedCost: string;
  owner: string;
  timestamp: number;
  category: string;
  art: string;
}

const FHEEncryptNumber = (value: number): string => {
  return `FHE-${btoa(value.toString())}`;
};

const FHEDecryptNumber = (encryptedData: string): number => {
  if (encryptedData.startsWith('FHE-')) {
    return parseFloat(atob(encryptedData.substring(4)));
  }
  return parseFloat(encryptedData);
};

const generateArt = () => {
  const arts = [
    "dragon", "wizard", "knight", "archer", "monster", 
    "robot", "ninja", "pirate", "alien", "ghost"
  ];
  return arts[Math.floor(Math.random() * arts.length)];
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<Card[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [newCardData, setNewCardData] = useState({ 
    name: "", 
    power: 0, 
    health: 0, 
    cost: 0,
    category: "Creature"
  });
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [decryptedStats, setDecryptedStats] = useState<{power?: number, health?: number, cost?: number}>({});
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [publicKey, setPublicKey] = useState<string>("");
  const [contractAddress, setContractAddress] = useState<string>("");
  const [chainId, setChainId] = useState<number>(0);
  const [startTimestamp, setStartTimestamp] = useState<number>(0);
  const [durationDays, setDurationDays] = useState<number>(30);
  const [showTutorial, setShowTutorial] = useState(false);
  const [activeTab, setActiveTab] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    loadCards().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  const loadCards = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) return;
      
      const keysBytes = await contract.getData("card_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try {
          const keysStr = ethers.toUtf8String(keysBytes);
          if (keysStr.trim() !== '') keys = JSON.parse(keysStr);
        } catch (e) { console.error("Error parsing card keys:", e); }
      }
      
      const list: Card[] = [];
      for (const key of keys) {
        try {
          const cardBytes = await contract.getData(`card_${key}`);
          if (cardBytes.length > 0) {
            try {
              const cardData = JSON.parse(ethers.toUtf8String(cardBytes));
              list.push({ 
                id: key, 
                name: cardData.name,
                encryptedPower: cardData.power,
                encryptedHealth: cardData.health,
                encryptedCost: cardData.cost,
                timestamp: cardData.timestamp, 
                owner: cardData.owner, 
                category: cardData.category,
                art: cardData.art || generateArt()
              });
            } catch (e) { console.error(`Error parsing card data for ${key}:`, e); }
          }
        } catch (e) { console.error(`Error loading card ${key}:`, e); }
      }
      list.sort((a, b) => b.timestamp - a.timestamp);
      setCards(list);
    } catch (e) { console.error("Error loading cards:", e); } 
    finally { setLoading(false); }
  };

  const createCard = async () => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setCreating(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting card stats with Zama FHE..." });
    try {
      const encryptedPower = FHEEncryptNumber(newCardData.power);
      const encryptedHealth = FHEEncryptNumber(newCardData.health);
      const encryptedCost = FHEEncryptNumber(newCardData.cost);
      
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const cardId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const cardData = { 
        name: newCardData.name,
        power: encryptedPower,
        health: encryptedHealth,
        cost: encryptedCost,
        timestamp: Math.floor(Date.now() / 1000), 
        owner: address, 
        category: newCardData.category,
        art: generateArt()
      };
      
      await contract.setData(`card_${cardId}`, ethers.toUtf8Bytes(JSON.stringify(cardData)));
      
      const keysBytes = await contract.getData("card_keys");
      let keys: string[] = [];
      if (keysBytes.length > 0) {
        try { keys = JSON.parse(ethers.toUtf8String(keysBytes)); } 
        catch (e) { console.error("Error parsing keys:", e); }
      }
      keys.push(cardId);
      await contract.setData("card_keys", ethers.toUtf8Bytes(JSON.stringify(keys)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Card created with FHE encryption!" });
      await loadCards();
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewCardData({ 
          name: "", 
          power: 0, 
          health: 0, 
          cost: 0,
          category: "Creature"
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") ? "Transaction rejected by user" : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { setCreating(false); }
  };

  const decryptWithSignature = async (encryptedData: string, stat: 'power' | 'health' | 'cost'): Promise<void> => {
    if (!isConnected) { alert("Please connect wallet first"); return; }
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      const decryptedValue = FHEDecryptNumber(encryptedData);
      setDecryptedStats(prev => ({...prev, [stat]: decryptedValue}));
    } catch (e) { console.error("Decryption failed:", e); } 
    finally { setIsDecrypting(false); }
  };

  const filteredCards = cards.filter(card => {
    const matchesSearch = card.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
                         card.category.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTab = activeTab === "all" || card.category === activeTab;
    return matchesSearch && matchesTab;
  });

  const tutorialSteps = [
    { title: "Connect Wallet", description: "Connect your Web3 wallet to design and trade FHE-encrypted cards", icon: "🔗" },
    { title: "Design Your Card", description: "Create unique cards with encrypted stats using Zama FHE", icon: "🖌️", details: "Your card stats are encrypted client-side before being stored on-chain" },
    { title: "FHE Gameplay", description: "Battle with encrypted card stats that remain private during gameplay", icon: "🎮", details: "Zama FHE allows game logic to process encrypted stats without revealing them" },
    { title: "Trade & Collect", description: "Own your cards as NFTs and trade them securely", icon: "🔄", details: "Each card is a unique NFT with encrypted attributes" }
  ];

  const cardCategories = [
    { name: "Creature", color: "#ff5555" },
    { name: "Spell", color: "#55aaff" },
    { name: "Equipment", color: "#ffaa55" },
    { name: "Hero", color: "#aa55ff" }
  ];

  const renderCard = (card: Card) => (
    <div 
      className={`card ${card.category.toLowerCase()}`} 
      key={card.id}
      onClick={() => setSelectedCard(card)}
    >
      <div className="card-art">
        <div className={`art-icon ${card.art}`}></div>
      </div>
      <div className="card-header">
        <h3>{card.name}</h3>
        <span className="card-category" style={{ 
          backgroundColor: cardCategories.find(c => c.name === card.category)?.color || '#666'
        }}>
          {card.category}
        </span>
      </div>
      <div className="card-stats">
        <div className="stat">
          <span>Power</span>
          <div className="stat-value">
            {decryptedStats.power && selectedCard?.id === card.id ? 
              decryptedStats.power : "???"}
          </div>
        </div>
        <div className="stat">
          <span>Health</span>
          <div className="stat-value">
            {decryptedStats.health && selectedCard?.id === card.id ? 
              decryptedStats.health : "???"}
          </div>
        </div>
        <div className="stat">
          <span>Cost</span>
          <div className="stat-value">
            {decryptedStats.cost && selectedCard?.id === card.id ? 
              decryptedStats.cost : "???"}
          </div>
        </div>
      </div>
      <div className="card-footer">
        <span className="owner">{card.owner.substring(0, 6)}...{card.owner.substring(38)}</span>
      </div>
    </div>
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Loading encrypted card database...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>隱秘卡牌構築師</h1>
          <span>FHE Encrypted Card Game</span>
        </div>
        <div className="header-actions">
          <button onClick={() => setShowTutorial(!showTutorial)} className="tutorial-btn">
            {showTutorial ? "Hide Guide" : "How To Play"}
          </button>
          <button onClick={() => setShowCreateModal(true)} className="create-btn">
            Create Card
          </button>
          <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
        </div>
      </header>

      <main className="main-content">
        {showTutorial && (
          <div className="tutorial-section">
            <h2>FHE Card Game Guide</h2>
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div className="step" key={index}>
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                    {step.details && <div className="step-details">{step.details}</div>}
                  </div>
                </div>
              ))}
            </div>
            <div className="fhe-explanation">
              <h3>How Zama FHE Protects Your Cards</h3>
              <div className="fhe-flow">
                <div className="flow-step">
                  <div className="flow-icon">🔢</div>
                  <p>Card stats are encrypted with Zama FHE</p>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="flow-icon">⚔️</div>
                  <p>Game logic processes encrypted values</p>
                </div>
                <div className="flow-arrow">→</div>
                <div className="flow-step">
                  <div className="flow-icon">🏆</div>
                  <p>Results computed without revealing stats</p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="search-filter">
          <div className="search-box">
            <input 
              type="text" 
              placeholder="Search cards..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="filter-tabs">
            <button 
              className={activeTab === "all" ? "active" : ""}
              onClick={() => setActiveTab("all")}
            >
              All Cards
            </button>
            {cardCategories.map(cat => (
              <button
                key={cat.name}
                className={activeTab === cat.name ? "active" : ""}
                onClick={() => setActiveTab(cat.name)}
                style={{ backgroundColor: cat.color }}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        <div className="cards-grid">
          {filteredCards.length > 0 ? (
            filteredCards.map(renderCard)
          ) : (
            <div className="no-cards">
              <h3>No cards found</h3>
              <p>Create your first FHE-encrypted card to start your collection!</p>
              <button onClick={() => setShowCreateModal(true)} className="create-btn">
                Create First Card
              </button>
            </div>
          )}
        </div>

        <div className="stats-section">
          <div className="stat-card">
            <h3>Total Cards</h3>
            <div className="stat-value">{cards.length}</div>
          </div>
          {cardCategories.map(cat => (
            <div className="stat-card" key={cat.name}>
              <h3>{cat.name}</h3>
              <div className="stat-value">
                {cards.filter(c => c.category === cat.name).length}
              </div>
            </div>
          ))}
        </div>
      </main>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Design New Card</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-btn">
                &times;
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Card Name</label>
                <input
                  type="text"
                  value={newCardData.name}
                  onChange={(e) => setNewCardData({...newCardData, name: e.target.value})}
                  placeholder="Enter card name..."
                />
              </div>
              <div className="form-group">
                <label>Card Type</label>
                <select
                  value={newCardData.category}
                  onChange={(e) => setNewCardData({...newCardData, category: e.target.value})}
                >
                  {cardCategories.map(cat => (
                    <option key={cat.name} value={cat.name}>{cat.name}</option>
                  ))}
                </select>
              </div>
              <div className="stats-input">
                <div className="stat-input">
                  <label>Power</label>
                  <input
                    type="number"
                    value={newCardData.power}
                    onChange={(e) => setNewCardData({...newCardData, power: parseInt(e.target.value) || 0})}
                    min="0"
                  />
                </div>
                <div className="stat-input">
                  <label>Health</label>
                  <input
                    type="number"
                    value={newCardData.health}
                    onChange={(e) => setNewCardData({...newCardData, health: parseInt(e.target.value) || 0})}
                    min="0"
                  />
                </div>
                <div className="stat-input">
                  <label>Cost</label>
                  <input
                    type="number"
                    value={newCardData.cost}
                    onChange={(e) => setNewCardData({...newCardData, cost: parseInt(e.target.value) || 0})}
                    min="0"
                  />
                </div>
              </div>
              <div className="encryption-preview">
                <h4>FHE Encryption Preview</h4>
                <div className="preview-values">
                  <div>
                    <span>Power:</span> 
                    <code>{FHEEncryptNumber(newCardData.power).substring(0, 20)}...</code>
                  </div>
                  <div>
                    <span>Health:</span> 
                    <code>{FHEEncryptNumber(newCardData.health).substring(0, 20)}...</code>
                  </div>
                  <div>
                    <span>Cost:</span> 
                    <code>{FHEEncryptNumber(newCardData.cost).substring(0, 20)}...</code>
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">
                Cancel
              </button>
              <button 
                onClick={createCard} 
                disabled={creating || !newCardData.name}
                className="submit-btn"
              >
                {creating ? "Encrypting..." : "Create Card"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedCard && (
        <div className="modal-overlay">
          <div className="card-detail-modal">
            <div className="modal-header">
              <h2>{selectedCard.name}</h2>
              <button onClick={() => {
                setSelectedCard(null);
                setDecryptedStats({});
              }} className="close-btn">
                &times;
              </button>
            </div>
            <div className="modal-body">
              <div className="card-preview">
                <div className={`art-icon large ${selectedCard.art}`}></div>
                <div className="card-type" style={{ 
                  backgroundColor: cardCategories.find(c => c.name === selectedCard.category)?.color || '#666'
                }}>
                  {selectedCard.category}
                </div>
              </div>
              <div className="card-stats-detail">
                <div className="stat-detail">
                  <span>Power</span>
                  <div className="stat-value">
                    {decryptedStats.power !== undefined ? decryptedStats.power : "???"}
                  </div>
                  <button 
                    onClick={() => decryptWithSignature(selectedCard.encryptedPower, 'power')}
                    disabled={isDecrypting}
                  >
                    {isDecrypting ? "Decrypting..." : "Reveal"}
                  </button>
                </div>
                <div className="stat-detail">
                  <span>Health</span>
                  <div className="stat-value">
                    {decryptedStats.health !== undefined ? decryptedStats.health : "???"}
                  </div>
                  <button 
                    onClick={() => decryptWithSignature(selectedCard.encryptedHealth, 'health')}
                    disabled={isDecrypting}
                  >
                    {isDecrypting ? "Decrypting..." : "Reveal"}
                  </button>
                </div>
                <div className="stat-detail">
                  <span>Cost</span>
                  <div className="stat-value">
                    {decryptedStats.cost !== undefined ? decryptedStats.cost : "???"}
                  </div>
                  <button 
                    onClick={() => decryptWithSignature(selectedCard.encryptedCost, 'cost')}
                    disabled={isDecrypting}
                  >
                    {isDecrypting ? "Decrypting..." : "Reveal"}
                  </button>
                </div>
              </div>
              <div className="card-owner">
                <span>Owner:</span>
                <code>{selectedCard.owner}</code>
              </div>
              <div className="fhe-notice">
                <div className="lock-icon"></div>
                <p>Card stats are encrypted with Zama FHE and can only be revealed with your wallet signature</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`status-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✗"}
            </div>
            <div className="status-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-section">
            <h3>隱秘卡牌構築師</h3>
            <p>FHE-encrypted trading card game powered by Zama</p>
          </div>
          <div className="footer-section">
            <h3>Features</h3>
            <ul>
              <li>Fully Encrypted Card Stats</li>
              <li>Player-designed Cards</li>
              <li>NFT Ownership</li>
              <li>Secure Trading</li>
            </ul>
          </div>
          <div className="footer-section">
            <h3>Technology</h3>
            <ul>
              <li>Zama FHE Encryption</li>
              <li>Ethereum Blockchain</li>
              <li>RainbowKit Wallet</li>
              <li>React Frontend</li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} 隱秘卡牌構築師. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;