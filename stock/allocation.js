const $ = (selector) => document.querySelector(selector);
const won = (value) => `₩${Math.round(value || 0).toLocaleString('ko-KR')}`;
const pct = (value) => `${value >= 0 ? '+' : ''}${Number(value || 0).toFixed(2)}%`;

const assetCatalog = [
  { ticker:'VTI', name:'미국 주식', short:'VTI', type:'stock', color:'#2864d7' },
  { ticker:'TLT', name:'미국 장기채', short:'TLT', type:'bond', color:'#27b7b0' },
  { ticker:'GLD', name:'금', short:'GLD', type:'gold', color:'#f2a000' },
  { ticker:'SHY', name:'현금성 자산', short:'SHY', type:'cash', color:'#9b61d7' },
  { ticker:'AAPL', name:'Apple', short:'AAPL', type:'stock', color:'#2864d7' },
  { ticker:'MSFT', name:'Microsoft', short:'MSFT', type:'stock', color:'#2864d7' },
  { ticker:'NVDA', name:'NVIDIA', short:'NVDA', type:'stock', color:'#2864d7' },
  { ticker:'005930', name:'삼성전자', short:'005930', type:'stock', color:'#2864d7' },
  { ticker:'000660', name:'SK하이닉스', short:'000660', type:'stock', color:'#2864d7' },
  { ticker:'KO', name:'Coca-Cola', short:'KO', type:'stock', color:'#2864d7' },
];
const defaults = [
  { ticker:'VTI', weight:30 }, { ticker:'TLT', weight:40 }, { ticker:'GLD', weight:15 }, { ticker:'SHY', weight:15 },
];
let liveData = {};
let portfolio = structuredClone(defaults);
let rebalance = 'monthly';
let chartState = null;

function asset(ticker) { return assetCatalog.find((item) => item.ticker === ticker) || assetCatalog[0]; }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char])); }

function renderPortfolio() {
  const list = $('#asset-list');
  list.innerHTML = portfolio.map((item, index) => {
    const info = asset(item.ticker);
    const options = assetCatalog.map((option) => `<option value="${option.ticker}" ${option.ticker === item.ticker ? 'selected' : ''}>${escapeHtml(option.name)} · ${option.short}</option>`).join('');
    return `<div class="asset-row" data-index="${index}"><span class="asset-type ${info.type}">${info.name}</span><select class="asset-select" aria-label="${info.name} 선택">${options}</select><input class="asset-weight" type="number" min="0" max="100" step="1" value="${item.weight}" aria-label="${info.name} 비중" /><button class="remove-asset" type="button" aria-label="${info.name} 삭제">×</button></div>`;
  }).join('');
  $('#asset-count').textContent = `${portfolio.length} / 10`;
  list.querySelectorAll('.asset-select').forEach((select) => select.addEventListener('change', (event) => { portfolio[Number(event.target.closest('.asset-row').dataset.index)].ticker = event.target.value; renderPortfolio(); }));
  list.querySelectorAll('.asset-weight').forEach((input) => input.addEventListener('input', (event) => { portfolio[Number(event.target.closest('.asset-row').dataset.index)].weight = Math.max(0, Number(event.target.value) || 0); updateAllocationView(); }));
  list.querySelectorAll('.remove-asset').forEach((button) => button.addEventListener('click', (event) => { if (portfolio.length <= 2) return; portfolio.splice(Number(event.target.closest('.asset-row').dataset.index), 1); renderPortfolio(); updateAllocationView(); }));
  updateAllocationView();
}

function updateAllocationView() {
  const total = portfolio.reduce((sum, item) => sum + Number(item.weight || 0), 0);
  $('#weight-total').textContent = `${total}%`;
  $('#donut-total').textContent = `${total}%`;
  const status = $('.weight-status');
  status.classList.toggle('invalid', total !== 100);
  $('#weight-status-text').textContent = total === 100 ? '합계 100% · 실행할 준비가 됐습니다.' : `합계 ${total}% · ${total < 100 ? `${100 - total}% 더 입력하세요.` : `${total - 100}% 줄여주세요.`}`;
  const stops = []; let cursor = 0;
  portfolio.forEach((item) => { const info = asset(item.ticker); const next = cursor + Number(item.weight || 0); stops.push(`${info.color} ${cursor}% ${next}%`); cursor = next; });
  $('#donut').style.background = `conic-gradient(${stops.join(',') || '#dce6f2 0 100%'})`;
  $('#legend').innerHTML = portfolio.map((item) => { const info = asset(item.ticker); return `<div class="legend-item" style="--legend-color:${info.color}"><span>${info.name}</span><strong>${item.weight}%</strong></div>`; }).join('');
}

function dateKey(value) { return String(value).slice(0, 10); }
function buildPriceSeries(ticker, dates) {
  const rows = liveData[ticker]?.rows || liveData[ticker] || [];
  const prices = new Map(rows.map((row) => [dateKey(row.date), Number(row.price)]));
  let last = null;
  return dates.map((date) => { if (prices.has(date)) last = prices.get(date); return last; });
}

function runBacktest() {
  const totalWeight = portfolio.reduce((sum, item) => sum + Number(item.weight || 0), 0);
  if (totalWeight !== 100) { $('#weight-status-text').textContent = '합계를 정확히 100%로 맞춘 뒤 실행하세요.'; $('.weight-status').classList.add('invalid'); return; }
  const years = Number($('#period-years').value);
  const tickers = portfolio.map((item) => item.ticker);
  const baseRows = liveData[tickers[0]]?.rows || [];
  if (!baseRows.length || tickers.some((ticker) => !(liveData[ticker]?.rows || []).length)) { $('#data-provider').textContent = '데이터를 불러오는 중입니다'; return; }
  const dates = baseRows.map((row) => dateKey(row.date)).slice(-years * 252);
  const series = Object.fromEntries(tickers.map((ticker) => [ticker, buildPriceSeries(ticker, dates)]));
  const firstValid = Math.max(0, ...tickers.map((ticker) => series[ticker].findIndex((value) => Number.isFinite(value))));
  const usableDates = dates.slice(firstValid); const usableSeries = Object.fromEntries(tickers.map((ticker) => [ticker, series[ticker].slice(firstValid)]));
  let cash = Number($('#initial-capital').value) || 0; const monthly = Number($('#monthly-contribution').value) || 0; const fee = (Number($('#fee-rate').value) || 0) / 100;
  const shares = Object.fromEntries(tickers.map((ticker) => [ticker, 0])); let invested = cash; let lastPeriod = ''; let rebalances = 0; const equity = [];
  const valueAt = (index) => cash + tickers.reduce((sum, ticker) => sum + shares[ticker] * (usableSeries[ticker][index] || 0), 0);
  const periodKey = (date) => { const month = Number(date.slice(5, 7)); if (rebalance === 'yearly') return date.slice(0, 4); if (rebalance === 'quarterly') return `${date.slice(0, 4)}-${Math.ceil(month / 3)}`; return date.slice(0, 7); };
  usableDates.forEach((date, index) => {
    const key = periodKey(date); const newMonth = index === 0 || date.slice(0, 7) !== usableDates[index - 1].slice(0, 7);
    if (index === 0 || newMonth) { if (index > 0 && monthly > 0) { cash += monthly; invested += monthly; } }
    if (key !== lastPeriod) {
      const available = valueAt(index); cash = 0;
      tickers.forEach((ticker, tickerIndex) => { const price = usableSeries[ticker][index] || 0; const target = available * (portfolio[tickerIndex].weight / 100); shares[ticker] = price > 0 ? (target * (1 - fee)) / price : 0; });
      rebalances += 1; lastPeriod = key;
    }
    equity.push(valueAt(index));
  });
  const finalValue = equity.at(-1) || 0; let peak = equity[0] || 1; let mdd = 0; let peakIndex = 0; let troughIndex = 0; let maxPeakIndex = 0;
  equity.forEach((value, index) => { if (value > peak) { peak = value; peakIndex = index; } const drawdown = ((value - peak) / peak) * 100; if (drawdown < mdd) { mdd = drawdown; maxPeakIndex = peakIndex; troughIndex = index; } });
  const dailyReturns = equity.slice(1).map((value, index) => equity[index] ? value / equity[index] - 1 : 0); const avg = dailyReturns.reduce((sum, value) => sum + value, 0) / Math.max(1, dailyReturns.length); const variance = dailyReturns.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, dailyReturns.length); const dayYears = Math.max(1 / 365, usableDates.length / 252); const cagr = (Math.pow(finalValue / Math.max(1, invested), 1 / dayYears) - 1) * 100; const volatility = Math.sqrt(variance) * Math.sqrt(252) * 100;
  const result = { dates: usableDates, equity, finalValue, invested, mdd, cagr, volatility, rebalances, drawdownRange: `${usableDates[maxPeakIndex]} ~ ${usableDates[troughIndex]}` }; renderResult(result); chartState = result; drawChart(result); $('#results-section').scrollIntoView({ behavior:'smooth', block:'start' });
}

function renderResult(result) { $('#result-final').textContent = won(result.finalValue); $('#result-invested').textContent = won(result.invested); $('#result-return').textContent = `총수익 ${pct(((result.finalValue - result.invested) / Math.max(1, result.invested)) * 100)}`; $('#result-mdd').textContent = pct(result.mdd); $('#result-cagr').textContent = pct(result.cagr); $('#result-volatility').textContent = pct(result.volatility); $('#result-rebalances').textContent = `${result.rebalances}회`; $('#result-drawdown-range').textContent = result.drawdownRange; $('#chart-current').textContent = won(result.finalValue); $('#result-period').textContent = `최근 ${$('#period-years').value}년 · ${rebalance === 'monthly' ? '월간' : rebalance === 'quarterly' ? '분기' : '연간'} 리밸런싱`; }

function drawChart(result) { const canvas = $('#portfolio-chart'); const ctx = canvas.getContext('2d'); const width = canvas.width; const height = canvas.height; ctx.clearRect(0, 0, width, height); const padding = { left: 18, right: 18, top: 18, bottom: 30 }; const min = Math.min(...result.equity) * .96; const max = Math.max(...result.equity) * 1.04; const range = max - min || 1; ctx.strokeStyle = '#e2e9f2'; ctx.lineWidth = 1; for(let row=1;row<5;row+=1){const y=padding.top+(height-padding.top-padding.bottom)*row/5;ctx.beginPath();ctx.moveTo(padding.left,y);ctx.lineTo(width-padding.right,y);ctx.stroke();} const point=(value,index)=>[padding.left+index/(result.equity.length-1)*(width-padding.left-padding.right),height-padding.bottom-(value-min)/range*(height-padding.top-padding.bottom)]; const gradient=ctx.createLinearGradient(0,padding.top,0,height-padding.bottom);gradient.addColorStop(0,'rgba(40,100,215,.22)');gradient.addColorStop(1,'rgba(40,100,215,0)'); ctx.beginPath(); result.equity.forEach((value,index)=>{const [x,y]=point(value,index);index?ctx.lineTo(x,y):ctx.moveTo(x,y)}); const last=point(result.equity.at(-1),result.equity.length-1);ctx.lineTo(last[0],height-padding.bottom);ctx.lineTo(padding.left,height-padding.bottom);ctx.closePath();ctx.fillStyle=gradient;ctx.fill();ctx.beginPath();result.equity.forEach((value,index)=>{const [x,y]=point(value,index);index?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.strokeStyle='#2864d7';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#8c9bad';ctx.font='12px Manrope';ctx.fillText(result.dates[0],padding.left,height-8);ctx.fillText(result.dates.at(-1),width-85,height-8); }

$('#portfolio-chart').addEventListener('mousemove', (event) => { if(!chartState)return; const canvas=event.currentTarget;const rect=canvas.getBoundingClientRect();const ratio=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));const index=Math.round(ratio*(chartState.equity.length-1));const tooltip=$('#portfolio-tooltip');tooltip.querySelector('b').textContent=chartState.dates[index];tooltip.querySelector('strong').textContent=won(chartState.equity[index]);tooltip.querySelector('small').textContent=`누적 수익 ${pct(((chartState.equity[index]-chartState.invested)/Math.max(1,chartState.invested))*100)}`;tooltip.style.left=`${Math.min(rect.width-155,Math.max(8,event.clientX-rect.left-70))}px`;tooltip.style.top=`${Math.max(8,event.clientY-rect.top-84)}px`;tooltip.classList.add('is-visible'); });
$('#portfolio-chart').addEventListener('mouseleave', () => $('#portfolio-tooltip').classList.remove('is-visible'));
$('#guide-toggle').addEventListener('click', () => { const panel=$('#guide-panel');const isOpen=!panel.hidden;panel.hidden=isOpen;$('#guide-toggle').setAttribute('aria-expanded',String(!isOpen));$('#guide-toggle').innerHTML=isOpen?'사용 가이드 보기 <span>↓</span>':'사용 가이드 닫기 <span>↑</span>'; });
$('#rebalance-options').addEventListener('click', (event) => { const button=event.target.closest('button');if(!button)return;rebalance=button.dataset.value;document.querySelectorAll('#rebalance-options button').forEach((item)=>item.classList.toggle('active',item===button)); });
$('#add-asset').addEventListener('click', () => { if(portfolio.length>=10)return;const used=new Set(portfolio.map((item)=>item.ticker));const next=assetCatalog.find((item)=>!used.has(item.ticker));if(next){portfolio.push({ticker:next.ticker,weight:0});renderPortfolio();} });
$('#equal-weight').addEventListener('click', () => { const weight=Math.floor(100/portfolio.length);portfolio=portfolio.map((item,index)=>({...item,weight:index===portfolio.length-1?100-weight*(portfolio.length-1):weight}));renderPortfolio(); });
$('#save-allocation').addEventListener('click', () => { localStorage.setItem('quantly-portfolio-allocation-v1',JSON.stringify({portfolio,rebalance}));$('#weight-status-text').textContent='이 포트폴리오를 저장했습니다.'; });
$('#reset-allocation').addEventListener('click', () => {portfolio=structuredClone(defaults);rebalance='monthly';document.querySelectorAll('#rebalance-options button').forEach((button)=>button.classList.toggle('active',button.dataset.value==='monthly'));renderPortfolio();});
$('#run-backtest').addEventListener('click', runBacktest);

(async function init(){ try{const response=await fetch(`data/live-market.json?v=${Date.now()}`);const payload=await response.json();liveData=payload.data||{};$('#data-provider').textContent=`${payload.provider} · ${new Date(payload.updatedAt).toLocaleDateString('ko-KR')}`;}catch{$('#data-provider').textContent='데이터 연결 실패 · 데모 실행 불가';} try{const saved=JSON.parse(localStorage.getItem('quantly-portfolio-allocation-v1'));if(saved?.portfolio?.length){portfolio=saved.portfolio;rebalance=saved.rebalance||'monthly';}}catch{} renderPortfolio();})();
