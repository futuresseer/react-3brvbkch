import React, { useState, useEffect, useRef } from 'react';

// v11.2: 新增 7連碰 / 8連碰 包牌功能，並針對包牌優化濾網邏輯
export default function App() {
  // --- 設定與狀態 ---
  const [numCount, setNumCount] = useState(8);
  const numCountRef = useRef(numCount); 

  // 內建離線備用數據 (2025/12 最新統計)
  const FALLBACK_COLD_DATA = ['06', '33', '04', '17', '09', '23', '24', '44', '48', '13'];
  const FALLBACK_HOT_DATA = ['41', '42', '12', '28', '08', '37', '18', '21', '10', '02'];

  const [coldNumbers, setColdNumbers] = useState(FALLBACK_COLD_DATA.slice(0, 8));
  const [hotNumbers, setHotNumbers] = useState(FALLBACK_HOT_DATA); 
  const [generatedSets, setGeneratedSets] = useState([]);
  const [mode, setMode] = useState('mix'); 
  const [useSmartFilter, setUseSmartFilter] = useState(true); 
  const [statusMsg, setStatusMsg] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [dataSource, setDataSource] = useState('default'); 

  useEffect(() => {
    numCountRef.current = numCount;
  }, [numCount]);

  // --- 介面操作 ---
  const handleCountChange = (newCount) => {
    setNumCount(newCount);
    setColdNumbers(prev => {
      const newArr = [...prev];
      if (newCount > prev.length) {
        return [...newArr, ...Array(newCount - prev.length).fill('')];
      } else {
        return newArr.slice(0, newCount);
      }
    });
  };

  const handleInputChange = (index, value) => {
    const newValue = value.replace(/[^0-9]/g, '');
    if (newValue !== '' && (parseInt(newValue) < 1 || parseInt(newValue) > 49)) return;
    const newColdNumbers = [...coldNumbers];
    newColdNumbers[index] = newValue;
    setColdNumbers(newColdNumbers);
  };

  const loadFallbackData = () => {
    setColdNumbers(FALLBACK_COLD_DATA.slice(0, numCount));
    setHotNumbers(FALLBACK_HOT_DATA);
    setDataSource('fallback');
    setStatusMsg('已載入內建冷熱數據');
  };

  const clearInputs = () => {
    setColdNumbers(Array(numCount).fill(''));
    setStatusMsg('');
  };

  // --- 核心演算法 ---
  const parseLottoHTML = (htmlString) => {
    const extractedNumbers = [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlString, 'text/html');
    const rows = doc.querySelectorAll('tr');

    rows.forEach(row => {
      const text = row.innerText || "";
      const hasDate = /\d{2,4}[/\-年]\d{1,2}[/\-月]\d{1,2}/.test(text);
      if (!hasDate) return;
      if (text.includes("期別") || text.includes("特別號")) return;

      const matches = text.match(/\b\d+\b/g);
      if (!matches) return;

      const rowInts = [];
      matches.forEach(m => {
        const num = parseInt(m);
        if (num >= 1 && num <= 49) rowInts.push(num);
      });

      const uniqueRow = [...new Set(rowInts)];
      if (uniqueRow.length < 5 || uniqueRow.length > 12) return;

      const sorted = [...uniqueRow].sort((a,b)=>a-b);
      let isSequential = true;
      for(let k=0; k<sorted.length-1; k++) {
        if (sorted[k+1] !== sorted[k]+1) {
          isSequential = false;
          break;
        }
      }
      if (isSequential && sorted.length > 3) return; 

      if (uniqueRow.length >= 6) {
        extractedNumbers.push(...uniqueRow.slice(0, 6));
      }
    });
    return extractedNumbers;
  };

  const fetchWithProxy = async (targetUrl, proxyType) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000); 

    try {
      let fetchUrl = '';
      if (proxyType === 'allorigins') {
        fetchUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;
      } else if (proxyType === 'corsproxy') {
        fetchUrl = `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`;
      }

      const res = await fetch(fetchUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      
      if (!res.ok) throw new Error('Network error');
      
      let html = '';
      if (proxyType === 'allorigins') {
        const data = await res.json();
        html = data.contents;
      } else {
        html = await res.text();
      }
      return html;
    } catch (err) {
      return null;
    }
  };

  const fetchLiveStats = async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    setStatusMsg('連線中...');
    
    const maxPages = 8;
    const targetBase = 'https://www.lotto-8.com/listlto.asp?indexpage=';
    let allNumbers = [];

    try {
      for (let i = 1; i <= maxPages; i++) {
        setStatusMsg(`分析第 ${i} / ${maxPages} 頁...`);
        const targetUrl = `${targetBase}${i}&orderby=new&t=${Date.now()}`;
        
        let html = await fetchWithProxy(targetUrl, 'allorigins');
        if (!html || html.length < 500) {
          html = await fetchWithProxy(targetUrl, 'corsproxy');
        }

        if (html) {
          const pageNums = parseLottoHTML(html);
          if (pageNums.length > 0) allNumbers.push(...pageNums);
        }
        await new Promise(r => setTimeout(r, 300));
      }

      if (allNumbers.length < 50) throw new Error('抓取數據不足');

      setStatusMsg('冷熱大數據運算中...');
      const freqAll = {};
      for (let n = 1; n <= 49; n++) freqAll[n] = 0;
      allNumbers.forEach(n => freqAll[n]++);
      
      const sortedCold = Object.entries(freqAll)
        .sort((a,b) => a[1] - b[1])
        .map(x => x[0].padStart(2,'0'));

      const hotLimit = 100 * 6;
      const recent100Nums = allNumbers.slice(0, hotLimit);
      const freqHot = {};
      for (let n = 1; n <= 49; n++) freqHot[n] = 0;
      recent100Nums.forEach(n => freqHot[n]++);

      const sortedHot = Object.entries(freqHot)
        .sort((a,b) => b[1] - a[1]) 
        .map(x => x[0].padStart(2,'0'))
        .slice(0, 10); 

      const finalColdSelection = sortedCold.slice(0, 10);
      const needed = numCountRef.current;
      setColdNumbers(finalColdSelection.slice(0, needed));
      setHotNumbers(sortedHot); 
      setDataSource('live');
      setStatusMsg(`更新成功！分析 ${allNumbers.length/6} 期，鎖定熱門號`);

    } catch (error) {
      console.error(error);
      loadFallbackData();
      setStatusMsg('連線受阻，已切換至離線精算數據庫');
    } finally {
      setIsUpdating(false);
    }
  };

  // --- 選號邏輯 (支援 size 參數) ---
  const generateNumbers = (selectedMode = mode, size = 6) => {
    setStatusMsg('');
    const validColdNums = coldNumbers.filter(n => n !== '').map(n => parseInt(n));
    const validHotNums = hotNumbers.map(n => parseInt(n));

    // 檢查冷門號數量是否足夠包牌
    if (selectedMode === 'cold_only' && validColdNums.length < size) {
      setStatusMsg(`錯誤：全冷門模式至少需要 ${size} 個有效號碼才能進行包牌`);
      return;
    }

    let newSet = [];
    let attempts = 0;
    let success = false;
    const maxAttempts = 500;

    while (!success && attempts < maxAttempts) {
      attempts++;
      newSet = [];
      
      if (selectedMode === 'hot_mix') {
        // 熱門混搭：選 1~3 個熱門號，剩下用冷門/隨機補足
        const shuffledHot = [...validHotNums].sort(() => 0.5 - Math.random());
        const pickCount = Math.floor(Math.random() * 3) + 1; 
        const pickedHot = shuffledHot.slice(0, pickCount);
        newSet.push(...pickedHot);

        // 排除已選的熱門號
        const availableCold = validColdNums.filter(n => !newSet.includes(n));
        const shuffledCold = availableCold.sort(() => 0.5 - Math.random());
        
        // 盡量填冷門
        for (let n of shuffledCold) {
          if (newSet.length >= size) break;
          newSet.push(n);
        }
        // 不足則隨機補
        while(newSet.length < size) {
          const r = Math.floor(Math.random()*49)+1;
          if(!newSet.includes(r)) newSet.push(r);
        }

      } else if (selectedMode === 'cold_only') {
        // 全冷門
        const shuffled = [...validColdNums].sort(() => 0.5 - Math.random());
        newSet = shuffled.slice(0, size);
        while(newSet.length < size) {
          const r = Math.floor(Math.random()*49)+1;
          if(!newSet.includes(r)) newSet.push(r);
        }
      } else {
        // 一般混搭：一半冷門，一半隨機
        const coldCountTarget = Math.floor(size / 2);
        const shuffledCold = [...validColdNums].sort(() => 0.5 - Math.random());
        newSet = shuffledCold.slice(0, coldCountTarget);
        while(newSet.length < size) {
          const r = Math.floor(Math.random()*49)+1;
          if(!newSet.includes(r)) newSet.push(r);
        }
      }

      if (useSmartFilter) {
        if (checkDistribution(newSet, size)) success = true;
      } else {
        success = true;
      }
    }

    if (!success) {
      setStatusMsg("無法生成符合規則的組合，請嘗試關閉濾網");
      return;
    }

    newSet.sort((a,b) => a-b);
    setGeneratedSets([newSet, ...generatedSets].slice(0, 10));
  };

  // 濾網：根據號碼數量動態調整嚴格度
  const checkDistribution = (nums, size) => {
    const counts = [0,0,0,0,0];
    for(let n of nums) counts[Math.floor(n/10)]++;
    
    // 如果是包牌 (size > 6)，允許同一區間出現最多 4 個 (原本是 < 4)
    const limit = size > 6 ? 5 : 4; 
    
    if (counts.some(c => c >= limit)) return false;
    
    // 一般 6 碼時的頭尾平衡檢查，包牌時放寬
    if (size === 6) {
      if (counts[0] >= 3 && counts[4] >= 3) return false;
      if (counts[4] >= 3 && counts[0] >= 2) return false;
    }

    return true;
  };

  const handleCopy = async () => {
    if (generatedSets.length === 0) return;
    const text = generatedSets.map((set, idx) => `第${idx+1}組 (${set.length}碼): ${set.map(n=>String(n).padStart(2,'0')).join(', ')}`).join('\n');
    try { await navigator.clipboard.writeText(text); setStatusMsg('已複製！'); } catch (err) {}
  };

  const handleDownload = () => {
    if (generatedSets.length === 0) return;
    const text = generatedSets.map((set, idx) => `第${idx+1}組 (${set.length}碼): ${set.map(n=>String(n).padStart(2,'0')).join(', ')}`).join('\n');
    const blob = new Blob([text], {type: 'text/plain'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lotto_${new Date().toISOString().slice(0,10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const getGridClass = () => {
    if (numCount === 9) return 'grid-cols-3';
    if (numCount === 10) return 'grid-cols-5';
    return 'grid-cols-4';
  };

  return (
    <div className="min-h-screen bg-slate-100 p-4 font-sans text-slate-800">
      <div className="max-w-md mx-auto bg-white rounded-2xl shadow-xl overflow-hidden border border-slate-200">
        
        {/* Header */}
        <div className="bg-blue-600 p-4 text-center shadow-lg relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-full bg-white opacity-5 transform -skew-x-12"></div>
          <h1 className="text-2xl font-bold text-white flex items-center justify-center gap-2 relative z-10">
            <span>🧮</span> 大樂透神算 v11.2
          </h1>
          <p className="text-blue-100 text-xs mt-1 relative z-10">新增進階包牌功能 (7/8連碰)</p>
        </div>

        <div className="p-6 space-y-5">
          
          {/* 設定區 */}
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-600">
                <span>⚙️</span> 冷門池大小
              </div>
              <div className="flex bg-white rounded-lg border border-slate-200 p-1">
                {[8, 9, 10].map(cnt => (
                  <button
                    key={cnt}
                    onClick={() => handleCountChange(cnt)}
                    className={`px-3 py-1 text-xs rounded font-bold transition-all ${
                      numCount === cnt ? 'bg-blue-500 text-white shadow-sm' : 'text-slate-400'
                    }`}
                  >
                    {cnt}碼
                  </button>
                ))}
              </div>
            </div>

            {/* 號碼輸入 */}
            <div className={`grid ${getGridClass()} gap-2 mb-3 relative`}>
              {isUpdating && (
                <div className="absolute inset-0 bg-white/90 z-20 flex flex-col items-center justify-center rounded backdrop-blur-sm">
                  <span className="text-2xl animate-spin">⏳</span>
                  <span className="text-xs font-bold text-blue-600 mt-2">{statusMsg}</span>
                </div>
              )}
              
              {coldNumbers.map((num, i) => (
                <input
                  key={i}
                  type="text"
                  inputMode="numeric"
                  value={num}
                  onChange={(e) => handleInputChange(i, e.target.value)}
                  className={`w-full aspect-square text-center text-lg font-bold border-2 rounded-lg focus:outline-none focus:border-blue-500 transition-all ${
                    dataSource === 'live' ? 'border-green-300 bg-green-50 text-green-700' :
                    dataSource === 'fallback' ? 'border-orange-300 bg-orange-50 text-orange-700' :
                    'border-slate-200 bg-white'
                  }`}
                  placeholder={i+1}
                  disabled={isUpdating}
                  maxLength={2}
                />
              ))}
            </div>

            <div className="flex gap-2">
              <button
                onClick={fetchLiveStats}
                disabled={isUpdating}
                className="flex-1 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50"
              >
                <span>☁️</span> 線上分析
              </button>
              <button
                onClick={loadFallbackData}
                disabled={isUpdating}
                className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-600 rounded-lg text-sm font-bold flex items-center gap-1 transition-all"
              >
                <span>💾</span> 備用
              </button>
              <button
                onClick={clearInputs}
                disabled={isUpdating}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-400 rounded-lg transition-all"
              >
                <span>🗑️</span>
              </button>
            </div>
            
            {statusMsg && !isUpdating && (
              <div className={`mt-2 text-[10px] text-center p-1 rounded ${
                statusMsg.includes('錯誤') || statusMsg.includes('受阻') ? 'text-red-500 bg-red-50' : 'text-slate-500 bg-slate-100'
              }`}>
                {statusMsg}
              </div>
            )}
          </div>

          {/* 模式選擇 */}
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setMode('mix')}
                className={`p-3 rounded-xl border-2 text-left transition-all ${
                  mode === 'mix' ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-slate-100 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-sm font-bold text-slate-700 flex items-center gap-2">
                  <span>⚡</span> 聰明混搭
                </div>
                <div className="text-[10px] text-slate-400 mt-1">3冷 + 3隨機</div>
              </button>
              <button
                onClick={() => setMode('cold_only')}
                className={`p-3 rounded-xl border-2 text-left transition-all ${
                  mode === 'cold_only' ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-100 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-sm font-bold text-slate-700 flex items-center gap-2">
                  <span>🛡️</span> 冷門包牌
                </div>
                <div className="text-[10px] text-slate-400 mt-1">6個全選冷門</div>
              </button>
            </div>
            
            <button
              onClick={() => setMode('hot_mix')}
              className={`p-3 rounded-xl border-2 text-left transition-all ${
                mode === 'hot_mix' ? 'border-orange-500 bg-orange-50 ring-1 ring-orange-500' : 'border-slate-100 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex justify-between items-center">
                <div className="text-sm font-bold text-slate-700 flex items-center gap-2">
                  <span>🔥</span> 熱門冷號對沖
                </div>
                <span className="text-[10px] bg-orange-100 text-orange-600 px-2 py-0.5 rounded-full font-bold">至少1熱</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-1">
                隨機 1~3 個近期熱門號 + 其餘冷門號
              </div>
            </button>
          </div>

          {/* 濾網開關 */}
          <div 
            onClick={() => setUseSmartFilter(!useSmartFilter)}
            className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${
              useSmartFilter ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-full ${useSmartFilter ? 'bg-emerald-500 text-white' : 'bg-slate-300 text-slate-500'}`}>
                <span>🕸️</span>
              </div>
              <div>
                <div className={`text-sm font-bold ${useSmartFilter ? 'text-emerald-700' : 'text-slate-500'}`}>
                  智慧濾網：{useSmartFilter ? '開啟' : '關閉'}
                </div>
                <div className="text-[10px] text-slate-400">排除不合理組合 (包牌時自動放寬)</div>
              </div>
            </div>
            <div className={`w-10 h-6 rounded-full relative transition-colors ${useSmartFilter ? 'bg-emerald-500' : 'bg-slate-300'}`}>
              <div className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow-md transition-all ${useSmartFilter ? 'left-5' : 'left-1'}`}></div>
            </div>
          </div>

          {/* 產生按鈕區 (主按鈕 + 包牌按鈕) */}
          <div className="space-y-2">
            <button
              onClick={() => generateNumbers(mode, 6)}
              disabled={isUpdating}
              className={`w-full py-4 rounded-xl font-bold text-lg shadow-lg transform active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50 ${
                mode === 'hot_mix' 
                ? 'bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-600 hover:to-red-700 text-white' 
                : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white'
              }`}
            >
              <span>🎰</span> 
              {mode === 'hot_mix' ? '生成 6 碼 (熱冷配)' : '立即生成 (6碼)'}
            </button>

            {/* 新增：包牌按鈕區 */}
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => generateNumbers(mode, 7)}
                disabled={isUpdating}
                className="py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-bold text-sm shadow-md transform active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-50"
              >
                <span>7️⃣</span> 7連碰 (7碼)
              </button>
              <button
                onClick={() => generateNumbers(mode, 8)}
                disabled={isUpdating}
                className="py-3 bg-fuchsia-600 hover:bg-fuchsia-700 text-white rounded-xl font-bold text-sm shadow-md transform active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-50"
              >
                <span>8️⃣</span> 8連碰 (8碼)
              </button>
            </div>
          </div>

          {/* 結果顯示區 */}
          {generatedSets.length > 0 && (
            <div className="space-y-3 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                <span className="text-xs font-bold text-slate-400">生成結果 (近10組)</span>
                <button onClick={() => setGeneratedSets([])} className="text-xs text-red-400 hover:text-red-500">清除</button>
              </div>
              {generatedSets.map((set, idx) => (
                <div key={idx} className="flex flex-col bg-white border border-slate-100 p-3 rounded-lg shadow-sm">
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-xs font-bold text-slate-400">#{idx+1}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${set.length > 6 ? 'bg-purple-100 text-purple-600' : 'bg-slate-100 text-slate-500'}`}>
                      {set.length}碼
                    </span>
                  </div>
                  <div className="flex gap-1.5 flex-wrap justify-center">
                    {set.map((n, i) => {
                      const strN = String(n).padStart(2,'0');
                      const isHot = hotNumbers.includes(strN);
                      const isCold = coldNumbers.includes(strN);
                      return (
                        <span key={i} className={`w-8 h-8 flex items-center justify-center rounded-full text-sm font-bold border ${
                          isHot ? 'bg-orange-100 text-orange-700 border-orange-200' :
                          isCold ? 'bg-blue-100 text-blue-700 border-blue-200' : 
                          'bg-slate-50 text-slate-600 border-slate-200'
                        }`}>
                          {strN}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-100">
                <button 
                  onClick={handleCopy}
                  className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all bg-slate-100 text-slate-600 hover:bg-slate-200"
                >
                  <span>📋</span> 複製文字
                </button>
                <button 
                  onClick={handleDownload}
                  className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-bold bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-100 transition-all"
                >
                  <span>💾</span> 下載存檔
                </button>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}