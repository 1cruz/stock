export interface ApiKey {
  id: string;
  name: string;
  key: string;
  provider: string;
}

export interface UserConfig {
  mode: 'MODE_A' | 'MODE_B';
  ruleCode: string;
  budget: number;
  currency: 'USD' | 'TWD' | 'JPY' | 'EUR';
  watchlist: string[];
  apiKeys: ApiKey[];
  activeApiKeyId: string | null;
}

export interface AnalysisReport {
  id: number;
  symbol: string;
  timestamp: string;
  content: string;
  isError?: boolean;
  isAuto?: boolean;
}

export interface StockData {
  symbol: string;
  price: number;
  change: number;
  volume: number;
}
