import express from "express";
import { createServer as createViteServer } from "vite";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import * as yfModule from 'yahoo-finance2';
import path from "path";

const yahooFinance = (yfModule as any).default;

dotenv.config();

// Initialize Yahoo Finance v3
const yf = new (yahooFinance as any)();

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;
  
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  // WebSocket for real-time notifications
  const wss = new WebSocketServer({ server });
  
  app.use(express.json());

  if (!process.env.GEMINI_API_KEY) {
    console.warn("WARNING: GEMINI_API_KEY environment variable is not set. AI analysis will fail unless a valid key is provided in API Settings.");
  } else {
    console.log("GEMINI_API_KEY environment variable is available.");
  }

  // Mock Database
  let userConfig = {
    mode: 'MODE_A',
    ruleCode: `// 規則：
// 1. 價格需在 20MA 之上
// 2. RSI 介於 40 到 60 之間 (不含邊界)
// 3. 今日成交量大於昨日成交量的 1.2 倍

const { price, ma20, rsi, current_volume, previous_volume } = market_data;

if ([price, ma20, rsi, current_volume, previous_volume].some(v => v === undefined || v === null)) {
    return false;
}

const cond1 = price > ma20;
const cond2 = rsi > 40 && rsi < 60;
const cond3 = current_volume > (previous_volume * 1.2);

return cond1 && cond2 && cond3;`,
    budget: 5000,
    currency: 'USD',
    watchlist: ['AAPL', 'TSLA', 'GOOGL', 'NVDA'],
    apiKeys: [
      { id: '1', name: 'Gemini Primary (Placeholder)', key: 'sk-xxxx', provider: 'Google' }
    ],
    activeApiKeyId: '1',
  };

  let analysisHistory: any[] = [];
  const lastAnalyzed: Record<string, number> = {}; // Track last analysis time per symbol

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

  // Helper to calculate RSI
  const calculateRSI = (prices: number[], periods: number = 14) => {
    if (prices.length < periods + 1) return null;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= periods; i++) {
      const diff = prices[i] - prices[i - 1];
      if (diff >= 0) gains += diff;
      else losses -= diff;
    }
    let avgGain = gains / periods;
    let avgLoss = losses / periods;

    for (let i = periods + 1; i < prices.length; i++) {
      const diff = prices[i] - prices[i - 1];
      let gain = 0;
      let loss = 0;
      if (diff >= 0) gain = diff;
      else loss = -diff;
      avgGain = (avgGain * (periods - 1) + gain) / periods;
      avgLoss = (avgLoss * (periods - 1) + loss) / periods;
    }
    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  };

  // Background Monitoring (Function 6)
  const startMonitoring = () => {
    setInterval(async () => {
      console.log("Running background rule check...");
      try {
        const symbols = userConfig.watchlist;
        const results = await Promise.all(
          symbols.map(async (symbol) => {
            try {
              // Fetch historical data for indicators
              const chart = await yf.chart(symbol, { period1: '1mo' });
              const quotes = chart.quotes;
              if (!quotes || quotes.length < 20) {
                const quote = await yf.quote(symbol);
                const price = (quote as any).regularMarketPrice || (quote as any).ask || 0;
                const currency = (quote as any).currency || 'USD';
                return { symbol, price, currency, marketData: null };
              }

              const closePrices = quotes.map(q => q.close).filter((c): c is number => c !== null);
              const volumes = quotes.map(q => q.volume).filter((v): v is number => v !== null);
              
              const price = closePrices[closePrices.length - 1];
              const ma20 = closePrices.slice(-20).reduce((a, b) => a + b, 0) / 20;
              const rsi = calculateRSI(closePrices);
              const current_volume = volumes[volumes.length - 1];
              const previous_volume = volumes[volumes.length - 2];
              
              const quote = await yf.quote(symbol);
              const currency = (quote as any).currency || 'USD';
              
              const marketData = {
                price,
                ma20,
                rsi,
                current_volume,
                previous_volume
              };

              return { symbol, price, currency, marketData };
            } catch (e) {
              console.error(`Error fetching data for ${symbol}:`, e);
              return { symbol, price: 0, currency: 'USD', marketData: null };
            }
          })
        );

        for (const { symbol, price, currency, marketData } of results) {
          if (price === 0 || !marketData) continue;

          // Check if already analyzed recently (e.g., in the last 1 hour) to avoid spam
          const now = Date.now();
          if (lastAnalyzed[symbol] && (now - lastAnalyzed[symbol] < 3600000)) {
            continue;
          }

          try {
            // Convert price to user's preferred currency before running the rule
            const convertedPrice = convertCurrency(price, currency, userConfig.currency);
            
            // Update marketData with converted price for the rule engine
            const ruleMarketData = { ...marketData, price: convertedPrice };
            
            // Safely evaluate user rule
            const ruleFn = new Function('market_data', userConfig.ruleCode);
            const isMatch = ruleFn(ruleMarketData);

            if (isMatch) {
              console.log(`Rule matched for ${symbol} at ${convertedPrice} ${userConfig.currency}. Triggering auto-analysis.`);
              lastAnalyzed[symbol] = now;
              
              // Trigger analysis logic (reusing the logic from the endpoint)
              await triggerAutoAnalysis(symbol, convertedPrice, `自動偵測：符合用戶設定規則`);
            }
          } catch (e) {
            console.error(`Rule evaluation error for ${symbol}:`, e);
          }
        }
      } catch (error) {
        console.error("Background monitoring error:", error);
      }
    }, 60000); // Check every minute
  };

  const triggerAutoAnalysis = async (symbol: string, price: number, reason: string) => {
    try {
      console.log(`Rule matched for ${symbol}. Notifying clients to perform analysis.`);
      
      // Notify all connected clients that a rule has matched
      // The first client to receive this will perform the analysis and save it back
      wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({ 
            type: 'RULE_MATCHED', 
            payload: { symbol, price, reason } 
          }));
        }
      });
    } catch (e: any) {
      console.error("Auto-analysis notification failed:", e.message || e);
    }
  };

  startMonitoring();

  // API Routes
  app.get("/api/config", (req, res) => res.json(userConfig));
  app.post("/api/config", (req, res) => {
    userConfig = { ...userConfig, ...req.body };
    res.json(userConfig);
  });

  app.get("/api/history", (req, res) => res.json(analysisHistory));

  // Get Real-time Prices
  app.get("/api/prices", async (req, res) => {
    try {
      const symbols = userConfig.watchlist;
      console.log(`Fetching prices for: ${symbols.join(', ')}`);
      const results = await Promise.all(
        symbols.map(async (symbol) => {
          try {
            const quote = await yf.quote(symbol);
            if (!quote) throw new Error('No quote returned');
            
            const price = (quote as any).regularMarketPrice || 
                          (quote as any).ask || 
                          (quote as any).bid || 
                          (quote as any).postMarketPrice || 
                          (quote as any).previousClose || 0;
            
            const changePercent = (quote as any).regularMarketChangePercent || 
                                  (quote as any).postMarketChangePercent || 0;
            
            const currency = (quote as any).currency || 'USD';
            
            return { symbol, price, changePercent, currency };
          } catch (e: any) {
            console.error(`Error fetching price for ${symbol}:`, e.message);
            return { symbol, price: 0, changePercent: 0, currency: 'USD' };
          }
        })
      );
      const priceMap = results.reduce((acc, curr) => {
        acc[curr.symbol] = { 
          price: curr.price, 
          changePercent: curr.changePercent,
          currency: curr.currency
        };
        return acc;
      }, {} as any);
      
      res.json({
        prices: priceMap,
        lastUpdated: new Date().toISOString()
      });
    } catch (error) {
      console.error("Failed to fetch prices:", error);
      res.status(500).json({ error: "Failed to fetch prices" });
    }
  });

  // Save a new analysis report
  app.post("/api/reports", (req, res) => {
    const { symbol, content, isAuto } = req.body;
    const report = {
      id: Date.now(),
      symbol,
      timestamp: new Date().toISOString(),
      content,
      isAuto: !!isAuto
    };
    
    analysisHistory.unshift(report);
    
    // Notify all connected clients
    wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: 'NOTIFICATION', payload: report }));
      }
    });
    
    res.json(report);
  });

  // Trigger Analysis (Legacy - now handled by frontend, but kept for background tasks)
  app.post("/api/analyze", async (req, res) => {
    // This endpoint is now just a placeholder or can be used for server-side triggers
    // For now, let's just return a message saying it's handled by frontend
    res.status(400).json({ error: "Analysis should be triggered from the frontend." });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
}

startServer();
