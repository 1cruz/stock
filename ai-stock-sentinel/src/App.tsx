import React, { useState, useEffect, useRef } from 'react';
import { 
  LineChart, 
  TrendingUp, 
  Settings, 
  Code, 
  Bell, 
  Search, 
  Plus, 
  Trash2, 
  X,
  RefreshCw,
  AlertCircle,
  Play, 
  Pause,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  PieChart,
  History,
  Coins
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import { Capacitor } from '@capacitor/core';
import { analyzeStock } from './services/geminiService';
import { UserConfig, AnalysisReport, StockData } from './types';

// --- Constants ---
const SHARED_APP_URL = 'https://ais-pre-2bxy37e36ub4fknvc3djdw-184100212131.asia-northeast1.run.app';
const API_BASE_URL = Capacitor.isNativePlatform() ? SHARED_APP_URL : '';
const WS_BASE_URL = Capacitor.isNativePlatform() 
  ? SHARED_APP_URL.replace('https:', 'wss:').replace('http:', 'ws:')
  : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;

// --- Components ---

const Header = () => (
  <header className="border-b border-zinc-800 bg-zinc-950/50 backdrop-blur-md sticky top-0 z-50">
    <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center">
          <TrendingUp className="text-black w-5 h-5" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-white">AI Stock Sentinel</h1>
      </div>
      <div className="flex items-center gap-4">
        <button className="p-2 text-zinc-400 hover:text-white transition-colors">
          <Bell className="w-5 h-5" />
        </button>
        <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700" />
      </div>
    </div>
  </header>
);

export default function App() {
  const [config, setConfig] = useState<UserConfig | null>(null);
  const [history, setHistory] = useState<AnalysisReport[]>([]);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'rules' | 'history' | 'api'>('dashboard');
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [notifications, setNotifications] = useState<AnalysisReport[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [analyzingSymbols, setAnalyzingSymbols] = useState<Set<string>>(new Set());
  const [showAddKey, setShowAddKey] = useState(false);
  const [newKeyData, setNewKeyData] = useState({ name: '', key: '', provider: 'Google' });
  const [collapsedReports, setCollapsedReports] = useState<Set<number>>(new Set());
  
  const [prices, setPrices] = useState<Record<string, { price: number, changePercent: number, currency: string, marketState?: string, prevClose?: number }>>({});
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const triggerAnalysisRef = useRef<any>(null);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const configRes = await fetch(`${API_BASE_URL}/api/config`);
        if (configRes.ok) setConfig(await configRes.json());
        
        const historyRes = await fetch(`${API_BASE_URL}/api/history`);
        if (historyRes.ok) setHistory(await historyRes.json());

        const priceRes = await fetch(`${API_BASE_URL}/api/prices`);
        if (priceRes.ok) {
          const data = await priceRes.json();
          setPrices(data.prices);
          setLastUpdated(data.lastUpdated);
        }
      } catch (error) {
        console.error("Failed to fetch initial data", error);
      }
    };

    fetchData();

    // Real-time price polling (every 30 seconds)
    const interval = setInterval(async () => {
      try {
        const priceRes = await fetch(`${API_BASE_URL}/api/prices`);
        if (priceRes.ok) {
          const data = await priceRes.json();
          setPrices(data.prices);
          setLastUpdated(data.lastUpdated);
        }
      } catch (error) {
        console.error("Failed to fetch prices", error);
      }
    }, 30000);

    const ws = new WebSocket(WS_BASE_URL);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'NOTIFICATION') {
          setNotifications(prev => [data.payload, ...prev]);
          setHistory(prev => [data.payload, ...prev]);
        } else if (data.type === 'RULE_MATCHED') {
          // Background rule matched, trigger analysis from frontend
          if (triggerAnalysisRef.current) {
            triggerAnalysisRef.current(data.payload.symbol, data.payload.price, data.payload.reason, true);
          }
        }
      } catch (e) {
        console.error("WS message error", e);
      }
    };
    ws.onerror = (err) => console.error("WebSocket error", err);
    return () => {
      ws.close();
      clearInterval(interval);
    };
  }, []);

  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshPrices = async () => {
    setIsRefreshing(true);
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout
      
      const priceRes = await fetch(`${API_BASE_URL}/api/prices`, { signal: controller.signal });
      clearTimeout(timeoutId);
      
      if (priceRes.ok) {
        const data = await priceRes.json();
        setPrices(data.prices);
        setLastUpdated(data.lastUpdated);
      } else {
        console.error("Manual refresh failed with status:", priceRes.status);
      }
    } catch (error) {
      console.error("Manual refresh failed", error);
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const toggleReport = (id: number) => {
    setCollapsedReports(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const updateConfig = async (newConfig: Partial<UserConfig>) => {
    const updated = await fetch(`${API_BASE_URL}/api/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newConfig)
    }).then(res => res.json());
    setConfig(updated);
  };

  const handleAddStock = async () => {
    if (!searchQuery || !config) return;
    const symbol = searchQuery.toUpperCase().trim();
    if (config.watchlist.includes(symbol)) {
      setSearchQuery('');
      return;
    }
    
    const newWatchlist = [...config.watchlist, symbol];
    await updateConfig({ watchlist: newWatchlist });
    
    // Fetch new price immediately
    await refreshPrices();
    
    setSearchQuery('');
  };

  const handleRemoveStock = async (symbol: string) => {
    if (!config) return;
    const newWatchlist = config.watchlist.filter(s => s !== symbol);
    await updateConfig({ watchlist: newWatchlist });
  };

  const triggerAnalysis = async (symbol: string, price: number, reason: string, isAuto: boolean = false) => {
    if (!config) return;
    
    // 1. Check if analysis was triggered too recently (within 1 minute) for the same symbol
    const lastReport = history.find(h => h.symbol === symbol);
    if (lastReport) {
      const timeDiff = Date.now() - new Date(lastReport.timestamp).getTime();
      // If it's an auto-trigger and too recent, skip to save tokens
      if (isAuto && timeDiff < 60000) return;
    }

    setAnalyzingSymbols(prev => new Set(prev).add(symbol));
    try {
      // 2. Get custom API key if available
      const activeKeyObj = config.apiKeys.find(k => k.id === config.activeApiKeyId);
      const customApiKey = (activeKeyObj?.provider === 'Google' && activeKeyObj?.key !== 'sk-xxxx') 
        ? activeKeyObj.key 
        : undefined;

      // 3. Find previous report for context
      const previousReport = lastReport?.content;

      // 4. Perform analysis
      const content = await analyzeStock(
        symbol, 
        price, 
        reason, 
        config.budget, 
        config.currency,
        customApiKey,
        previousReport
      );

      // 5. Check for similarity or "No change" message
      const isNoChange = content.includes("無顯著差異") || content.trim() === previousReport?.trim();
      
      if (isNoChange && lastReport) {
        console.log(`Analysis for ${symbol} resulted in no significant change. Skipping save.`);
        setAnalyzingSymbols(prev => {
          const next = new Set(prev);
          next.delete(symbol);
          return next;
        });
        return;
      }

      // 6. Save the report to the server
      const res = await fetch(`${API_BASE_URL}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, content, isAuto })
      });
      
      if (!res.ok) {
        throw new Error("Failed to save report to server");
      }

      const report = await res.json();
      
      // 7. Update local state immediately for better UX (Sorted newest to oldest)
      setHistory(prev => [report, ...prev].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()));
      
      // 8. Auto switch to history to see results
      setActiveTab('history');
      
    } catch (error: any) {
      console.error("Analysis error:", error);
      alert(`Analysis failed: ${error.message}`);
    } finally {
      setAnalyzingSymbols(prev => {
        const next = new Set(prev);
        next.delete(symbol);
        return next;
      });
    }
  };

  useEffect(() => {
    triggerAnalysisRef.current = triggerAnalysis;
  }, [triggerAnalysis]);

  if (!config) return <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-500">Loading Sentinel...</div>;

  const currencySymbols: Record<string, string> = {
    'USD': '$',
    'TWD': 'NT$',
    'JPY': '¥',
    'EUR': '€'
  };

  const currencyRates: Record<string, number> = {
    'USD': 1,
    'TWD': 32.1,
    'JPY': 150.5,
    'EUR': 0.92
  };

  const convertCurrency = (amount: number, from: string, to: string) => {
    const fromRate = currencyRates[from] || 1;
    const toRate = currencyRates[to] || 1;
    if (from === to) return amount;
    return (amount / fromRate) * toRate;
  };

  if (!config) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <RefreshCw className="w-8 h-8 text-emerald-500 animate-spin" />
          <p className="text-zinc-400 animate-pulse">Initializing Sentinel...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans selection:bg-emerald-500/30">
      <Header />
      
      <main className="max-w-7xl mx-auto px-4 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Sidebar Navigation */}
          <aside className="lg:col-span-3 space-y-2">
            <nav className="space-y-1">
              {[
                { id: 'dashboard', label: 'Dashboard', icon: LineChart },
                { id: 'rules', label: 'Rule Engine', icon: Code },
                { id: 'api', label: 'API Settings', icon: Settings },
                { id: 'history', label: 'Analysis History', icon: History },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id as any)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 ${
                    activeTab === item.id 
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  <item.icon className="w-5 h-5" />
                  <span className="font-medium">{item.label}</span>
                </button>
              ))}
            </nav>

            <div className="pt-8 space-y-4">
              <div className="px-4 py-4 bg-zinc-900/50 rounded-2xl border border-zinc-800">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-sm font-semibold text-zinc-400 uppercase tracking-wider">Monitoring</span>
                  <button 
                    onClick={() => setIsMonitoring(!isMonitoring)}
                    className={`p-2 rounded-full transition-all ${
                      isMonitoring ? 'bg-emerald-500 text-black' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {isMonitoring ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </button>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-500">Mode</span>
                    <select 
                      value={config.mode}
                      onChange={(e) => updateConfig({ mode: e.target.value as any })}
                      className="bg-transparent text-emerald-400 font-medium outline-none cursor-pointer"
                    >
                      <option value="MODE_A">Mode A (Local)</option>
                      <option value="MODE_B">Mode B (AI Live)</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-500">Currency</span>
                    <select 
                      value={config.currency}
                      onChange={(e) => {
                        const newCurrency = e.target.value as any;
                        const oldCurrency = config.currency;
                        const convertedBudget = convertCurrency(config.budget, oldCurrency, newCurrency);
                        updateConfig({ 
                          currency: newCurrency,
                          budget: Math.round(convertedBudget)
                        });
                      }}
                      className="bg-transparent text-emerald-400 font-medium outline-none cursor-pointer"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="TWD">TWD (NT$)</option>
                      <option value="JPY">JPY (¥)</option>
                      <option value="EUR">EUR (€)</option>
                    </select>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-zinc-500">Budget</span>
                    <div className="flex items-center gap-1">
                      <span className="text-zinc-400 font-mono text-xs">{currencySymbols[config.currency]}</span>
                      <input 
                        type="number" 
                        value={config.budget}
                        onChange={(e) => updateConfig({ budget: Number(e.target.value) })}
                        className="bg-transparent text-white font-medium w-20 text-right outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </aside>

          {/* Main Content Area */}
          <div className="lg:col-span-9">
            <AnimatePresence mode="wait">
              {activeTab === 'dashboard' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-6"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-bold">Market Watch</h2>
                      <div className="flex items-center gap-2 mt-1">
                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <p className="text-zinc-500 text-xs">
                          Live Market Data {lastUpdated && `• Last updated: ${new Date(lastUpdated).toLocaleTimeString()}`}
                          <span className="ml-2 opacity-50">(Data may be delayed by 15-20 mins)</span>
                        </p>
                        <button 
                          onClick={refreshPrices}
                          disabled={isRefreshing}
                          className={`text-emerald-500 hover:text-emerald-400 transition-colors ${isRefreshing ? 'animate-spin' : ''}`}
                          title="Refresh prices"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <div className="relative">
                        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                        <input 
                          type="text" 
                          placeholder="Search symbol (e.g. MSFT)" 
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAddStock()}
                          className="bg-zinc-900 border border-zinc-800 rounded-lg pl-9 pr-4 py-2 text-sm focus:border-emerald-500 outline-none transition-all"
                        />
                      </div>
                      <button 
                        onClick={handleAddStock}
                        className="bg-emerald-500 text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-emerald-400 transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Add Stock
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {config.watchlist.map((symbol) => (
                      <div key={symbol} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 hover:border-zinc-700 transition-all group relative">
                        <button 
                          onClick={() => handleRemoveStock(symbol)}
                          className="absolute top-4 right-4 text-zinc-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
                          title="Remove from watchlist"
                        >
                          <X className="w-4 h-4" />
                        </button>
                        <div className="flex items-center justify-between mb-4">
                          <div>
                            <h3 className="text-xl font-bold">{symbol}</h3>
                            <div className="flex items-center gap-2">
                              <p className="text-zinc-500 text-xs uppercase tracking-wider">{prices[symbol]?.marketState || 'Market Asset'}</p>
                              {prices[symbol]?.marketState === 'REGULAR' && (
                                <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-2xl font-mono font-bold">
                              <span className="text-zinc-500 text-sm mr-1">{currencySymbols[config.currency]}</span>
                              {prices[symbol] !== undefined ? (
                                prices[symbol].price > 0 
                                  ? convertCurrency(prices[symbol].price, prices[symbol].currency, config.currency).toFixed(2) 
                                  : <span className="text-zinc-600 text-lg">N/A</span>
                              ) : '---'}
                            </p>
                            {prices[symbol]?.prevClose && (
                              <p className="text-zinc-500 text-[10px] uppercase tracking-tighter mt-0.5">
                                Prev Close: {convertCurrency(prices[symbol].prevClose, prices[symbol].currency, config.currency).toFixed(2)}
                              </p>
                            )}
                            <p className={`text-sm font-medium ${
                              (prices[symbol]?.changePercent || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}>
                              {prices[symbol] !== undefined ? (
                                <>
                                  {(prices[symbol]?.changePercent || 0) >= 0 ? '+' : ''}
                                  {(prices[symbol]?.changePercent || 0).toFixed(2)}%
                                </>
                              ) : (
                                '0.00%'
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => {
                              const stockPrice = prices[symbol]?.price || 0;
                              const stockCurrency = prices[symbol]?.currency || 'USD';
                              const convertedPrice = convertCurrency(stockPrice, stockCurrency, config.currency);
                              triggerAnalysis(symbol, convertedPrice, `Manual trigger for deep analysis in ${config.currency}`);
                            }}
                            disabled={analyzingSymbols.has(symbol)}
                            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2 ${
                              analyzingSymbols.has(symbol) 
                                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed' 
                                : 'bg-zinc-800 text-white hover:bg-zinc-700'
                            }`}
                          >
                            {analyzingSymbols.has(symbol) ? (
                              <>
                                <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                                Analyzing...
                              </>
                            ) : (
                              <>
                                <PieChart className="w-4 h-4" /> Analyze
                              </>
                            )}
                          </button>
                          <button 
                            onClick={() => handleRemoveStock(symbol)}
                            className="p-2 text-zinc-500 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {activeTab === 'rules' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-6"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-bold">Rule Engine</h2>
                      <p className="text-zinc-500">Define local triggers using JavaScript logic.</p>
                    </div>
                    <button 
                      onClick={() => updateConfig({ ruleCode: config.ruleCode })}
                      className="bg-emerald-500 text-black px-6 py-2 rounded-lg font-bold hover:bg-emerald-400"
                    >
                      Save Rules
                    </button>
                  </div>

                    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-400">
                          <TrendingUp className="w-6 h-6" />
                        </div>
                        <div>
                          <h3 className="font-bold text-lg">Background Monitoring</h3>
                          <p className="text-zinc-500 text-sm">Sentinel is actively scanning your watchlist every 60 seconds.</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span className="text-emerald-400 text-xs font-bold uppercase tracking-widest">Active</span>
                      </div>
                    </div>

                    <div className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
                    <div className="bg-zinc-800/50 px-4 py-2 border-b border-zinc-800 flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full bg-red-500/50" />
                      <div className="w-3 h-3 rounded-full bg-amber-500/50" />
                      <div className="w-3 h-3 rounded-full bg-emerald-500/50" />
                      <span className="text-xs text-zinc-500 font-mono ml-2">rule_engine.js</span>
                    </div>
                    <textarea 
                      value={config.ruleCode}
                      onChange={(e) => setConfig({ ...config, ruleCode: e.target.value })}
                      className="w-full h-[400px] bg-transparent p-6 font-mono text-emerald-400 outline-none resize-none"
                      spellCheck={false}
                    />
                  </div>

                  <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex gap-3">
                    <AlertTriangle className="text-amber-500 w-5 h-5 shrink-0" />
                    <div className="text-sm text-amber-200/80">
                      <p>Rules are executed locally for low-latency monitoring. When a rule returns <code className="text-amber-400">true</code>, the AI Analysis module will be triggered automatically.</p>
                      <p className="mt-2 text-xs opacity-70">Available variables in <code className="text-amber-400">market_data</code>: <code className="text-amber-400">price, ma20, rsi, current_volume, previous_volume</code></p>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === 'api' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-6"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-bold">API Settings</h2>
                      <p className="text-zinc-500">Manage and switch between multiple API keys.</p>
                    </div>
                    {!showAddKey && (
                      <button 
                        onClick={() => setShowAddKey(true)}
                        className="bg-emerald-500 text-black px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 hover:bg-emerald-400 transition-colors"
                      >
                        <Plus className="w-4 h-4" /> Add API Key
                      </button>
                    )}
                  </div>

                  {showAddKey && (
                    <motion.div 
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-4"
                    >
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-zinc-500 uppercase">Key Name</label>
                          <input 
                            type="text" 
                            placeholder="e.g. My Gemini Key"
                            value={newKeyData.name}
                            onChange={(e) => setNewKeyData({...newKeyData, name: e.target.value})}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm focus:border-emerald-500 outline-none"
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-zinc-500 uppercase">Provider</label>
                          <select 
                            value={newKeyData.provider}
                            onChange={(e) => setNewKeyData({...newKeyData, provider: e.target.value})}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm focus:border-emerald-500 outline-none"
                          >
                            <option value="Google">Google (Gemini)</option>
                            <option value="OpenAI">OpenAI</option>
                            <option value="Anthropic">Anthropic</option>
                          </select>
                        </div>
                        <div className="space-y-2">
                          <label className="text-xs font-bold text-zinc-500 uppercase">API Key</label>
                          <input 
                            type="password" 
                            placeholder="Paste your key here"
                            value={newKeyData.key}
                            onChange={(e) => setNewKeyData({...newKeyData, key: e.target.value})}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-2 text-sm focus:border-emerald-500 outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end gap-3 pt-2">
                        <button 
                          onClick={() => setShowAddKey(false)}
                          className="px-4 py-2 text-sm font-bold text-zinc-500 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button 
                          onClick={() => {
                            if (newKeyData.name && newKeyData.key) {
                              const newKey = { id: Date.now().toString(), ...newKeyData };
                              updateConfig({ apiKeys: [...config.apiKeys, newKey], activeApiKeyId: newKey.id });
                              setNewKeyData({ name: '', key: '', provider: 'Google' });
                              setShowAddKey(false);
                            }
                          }}
                          className="bg-emerald-500 text-black px-6 py-2 rounded-lg text-sm font-bold hover:bg-emerald-400"
                        >
                          Save Key
                        </button>
                      </div>
                    </motion.div>
                  )}

                  <div className="space-y-4">
                    {config.apiKeys.length === 0 ? (
                      <div className="text-center py-20 text-zinc-600 border border-dashed border-zinc-800 rounded-2xl">No API keys added.</div>
                    ) : (
                      config.apiKeys.map((apiKey) => (
                        <div 
                          key={apiKey.id} 
                          className={`p-6 rounded-2xl border transition-all cursor-pointer ${
                            config.activeApiKeyId === apiKey.id 
                              ? 'bg-emerald-500/5 border-emerald-500/30' 
                              : 'bg-zinc-900 border-zinc-800 hover:border-zinc-700'
                          }`}
                          onClick={() => updateConfig({ activeApiKeyId: apiKey.id })}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                                config.activeApiKeyId === apiKey.id ? 'bg-emerald-500 text-black' : 'bg-zinc-800 text-zinc-400'
                              }`}>
                                <Settings className="w-5 h-5" />
                              </div>
                              <div>
                                <h3 className="font-bold text-lg">{apiKey.name}</h3>
                                <p className="text-zinc-500 text-sm">{apiKey.provider} • {apiKey.key.replace(/.(?=.{4})/g, '*')}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              {config.activeApiKeyId === apiKey.id && (
                                <span className="bg-emerald-500/20 text-emerald-400 text-xs font-bold px-2 py-1 rounded uppercase tracking-wider border border-emerald-500/20">Active</span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const newKeys = config.apiKeys.filter(k => k.id !== apiKey.id);
                                  updateConfig({ 
                                    apiKeys: newKeys, 
                                    activeApiKeyId: config.activeApiKeyId === apiKey.id ? (newKeys[0]?.id || null) : config.activeApiKeyId 
                                  });
                                }}
                                className="p-2 text-zinc-500 hover:text-red-400 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
                    <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">Security Note</h3>
                    <p className="text-sm text-zinc-500 leading-relaxed">
                      API keys are stored locally in your session. Switching keys will update the active provider for all subsequent AI analysis requests. 
                      Ensure you have the correct permissions for each provider.
                    </p>
                  </div>
                </motion.div>
              )}

              {activeTab === 'history' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="space-y-6"
                >
                  <h2 className="text-2xl font-bold">Analysis History</h2>
                  <div className="space-y-4">
                    {history.length === 0 ? (
                      <div className="text-center py-20 text-zinc-600">No analysis reports yet.</div>
                    ) : (
                      history.map((report) => {
                        const isCollapsed = collapsedReports.has(report.id);
                        return (
                          <div key={report.id} className={`bg-zinc-900 border rounded-2xl overflow-hidden ${report.isError ? 'border-red-500/50' : 'border-zinc-800'}`}>
                            <div 
                              onClick={() => toggleReport(report.id)}
                              className={`px-6 py-4 border-b flex items-center justify-between cursor-pointer hover:bg-zinc-800/50 transition-colors ${
                                report.isError ? 'bg-red-500/10 border-red-500/20' : 'bg-zinc-800/30 border-zinc-800'
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <span className={`${report.isError ? 'bg-red-500' : 'bg-emerald-500'} text-black px-2 py-0.5 rounded text-xs font-bold`}>{report.symbol}</span>
                                <span className="text-zinc-500 text-xs">{new Date(report.timestamp).toLocaleString()}</span>
                                {report.isAuto && !report.isError && (
                                  <span className="bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border border-zinc-700">Auto-Detected</span>
                                )}
                                {report.isError && (
                                  <span className="bg-red-500/20 text-red-400 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border border-red-500/20">System Error</span>
                                )}
                              </div>
                              {isCollapsed ? <ChevronRight className="w-4 h-4 text-zinc-600" /> : <ChevronDown className="w-4 h-4 text-zinc-600" />}
                            </div>
                            <AnimatePresence initial={false}>
                              {!isCollapsed && (
                                <motion.div 
                                  initial={{ height: 0, opacity: 0 }}
                                  animate={{ height: 'auto', opacity: 1 }}
                                  exit={{ height: 0, opacity: 0 }}
                                  transition={{ duration: 0.3, ease: "easeInOut" }}
                                  className="overflow-hidden"
                                >
                                  <div className={`p-6 prose prose-invert max-w-none ${report.isError ? 'prose-red' : 'prose-emerald'}`}>
                                    <ReactMarkdown>{report.content}</ReactMarkdown>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Real-time Notification Toast */}
      <AnimatePresence>
        {notifications.slice(0, 1).map((notif) => (
          <motion.div
            key={notif.id}
            initial={{ opacity: 0, x: 100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 100 }}
            className={`fixed bottom-8 right-8 w-80 p-4 rounded-2xl shadow-2xl z-[100] cursor-pointer ${
              notif.isError ? 'bg-red-500 text-white' : 'bg-emerald-500 text-black'
            }`}
            onClick={() => {
              setActiveTab('history');
              setNotifications([]);
            }}
          >
            <div className="flex items-center gap-3 mb-2">
              {notif.isError ? <AlertCircle className="w-5 h-5" /> : <TrendingUp className="w-5 h-5" />}
              <span className="font-bold">{notif.isError ? 'System Error' : 'AI Signal Triggered!'}</span>
            </div>
            <p className="text-sm font-medium">
              {notif.isError ? notif.content.replace(/⚠️ \*\*.*\*\*: /, '') : `Deep analysis for ${notif.symbol} is ready.`}
            </p>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
