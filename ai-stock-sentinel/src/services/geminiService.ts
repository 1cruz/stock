import { GoogleGenAI } from "@google/genai";

export async function analyzeStock(
  symbol: string, 
  price: number, 
  reason: string, 
  budget: number, 
  currency: string, 
  customApiKey?: string,
  previousReport?: string
) {
  const apiKey = customApiKey || process.env.GEMINI_API_KEY;
  
  if (!apiKey) {
    throw new Error("No Gemini API key found. Please check your API Settings.");
  }

  const ai = new GoogleGenAI({ apiKey });
  
  const contextPrompt = previousReport 
    ? `這是該股票之前的分析報告摘要：\n---\n${previousReport}\n---\n\n請根據當前走勢提供「增量分析」。`
    : "這是該股票的首次分析。";

  const response = await ai.models.generateContent({
    model: "gemini-3.1-pro-preview",
    contents: `
      請針對以下股票進行深度分析：
      股票代碼: ${symbol}
      當前價格: ${price} ${currency}
      觸發原因: ${reason}
      用戶月度預算: ${budget} ${currency}
      
      ${contextPrompt}
      
      請遵循以下輸出原則（請使用繁體中文回答）：
      1. **絕對聚焦差異**：如果與上次報告相比，價格、趨勢、新聞都沒有顯著變化，請直接回答「**與前篇分析無顯著差異**」這幾個字即可。
      2. **增量分析**：如果有變化，請僅列出「發生了什麼新變化」以及「這對預測有什麼影響」。
      3. **禁止重複**：不要重新列出基本面、長期風險等已經在上一篇提到的內容。
      4. **輸出格式**：
         - 若有變化：使用 Markdown 標註「新動態」與「策略調整」。
         - 若無變化：僅輸出「與前篇分析無顯著差異」。
      
      請保持極度簡潔，僅在有真正「新資訊」時才提供詳細內容。
    `
  });

  if (!response.text) {
    throw new Error("AI returned an empty response. This might be due to an invalid API key or safety filters.");
  }

  return response.text;
}
