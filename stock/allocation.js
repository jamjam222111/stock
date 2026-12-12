const $ = (selector) => document.querySelector(selector);
const won = (value) => `₩${Math.round(value || 0).toLocaleString('ko-KR')}`;
const pct = (value) => `${value >= 0 ? '+' : ''}${Number(value || 0).toFixed(2)}%`;
const moneyDisplay = (value, suffix = '') => { const amount = Math.max(0, Number(value) || 0); return `₩${Math.round(amount).toLocaleString('ko-KR')} · ${Math.round(amount / 10000).toLocaleString('ko-KR')}만원${suffix}`; };

const assetCatalog = [
  { ticker:'VTI', name:'미국 주식', short:'VTI', type:'stock', color:'#2864d7' },
  { ticker:'TLT', name:'미국 장기채', short:'TLT', type:'bond', color:'#27b7b0' },
  { ticker:'GLD', name:'금', short:'GLD', type:'gold', color:'#f2a000' },
  { ticker:'SHY', name:'현금성 자산', short:'SHY', type:'cash', color:'#9b61d7' },
  { ticker:'BTC', name:'비트코인', short:'BTC', type:'crypto', color:'#f28b28' },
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
let macroData = {};
let autoAllocationActive = false;
let portfolio = structuredClone(defaults);
let rebalance = 'monthly';
let chartState = null;

function asset(ticker) { return assetCatalog.find((item) => item.ticker === ticker) || assetCatalog[0]; }
function markManualEdit() { autoAllocationActive = false; if ($('#auto-allocation-status')) $('#auto-allocation-status').textContent = '직접 수정한 비중을 유지하고 있습니다.'; }
function updateMoneyPreviews() { const initial = $('#initial-capital')?.value; const monthly = $('#monthly-contribution')?.value; if ($('#initial-capital-preview')) $('#initial-capital-preview').textContent = moneyDisplay(initial); if ($('#monthly-contribution-preview')) $('#monthly-contribution-preview').textContent = moneyDisplay(monthly, '/월'); }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char])); }

function renderPortfolio() {
  const list = $('#asset-list');
  list.innerHTML = portfolio.map((item, index) => {
    const info = asset(item.ticker);
    const options = assetCatalog.map((option) => `<option value="${option.ticker}" ${option.ticker === item.ticker ? 'selected' : ''}>${escapeHtml(option.name)} · ${option.short}</option>`).join('');
    return `<div class="asset-row" data-index="${index}"><span class="asset-type ${info.type}">${info.name}</span><select class="asset-select" aria-label="${info.name} 선택">${options}</select><input class="asset-weight" type="number" min="0" max="100" step="1" value="${item.weight}" aria-label="${info.name} 비중" /><button class="remove-asset" type="button" aria-label="${info.name} 삭제">×</button></div>`;
  }).join('');
  $('#asset-count').textContent = `${portfolio.length} / 10`;
  list.querySelectorAll('.asset-select').forEach((select) => select.addEventListener('change', (event) => { markManualEdit(); portfolio[Number(event.target.closest('.asset-row').dataset.index)].ticker = event.target.value; renderPortfolio(); }));
  list.querySelectorAll('.asset-weight').forEach((input) => input.addEventListener('input', (event) => { markManualEdit(); portfolio[Number(event.target.closest('.asset-row').dataset.index)].weight = Math.max(0, Number(event.target.value) || 0); updateAllocationView(); }));
  list.querySelectorAll('.remove-asset').forEach((button) => button.addEventListener('click', (event) => { if (portfolio.length <= 2) return; markManualEdit(); portfolio.splice(Number(event.target.closest('.asset-row').dataset.index), 1); renderPortfolio(); updateAllocationView(); }));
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
  $('#donut').setAttribute('aria-label', `포트폴리오 자산 배분 차트. ${portfolio.map((item) => `${asset(item.ticker).name} ${item.weight}%`).join(', ')}. 합계 ${total}%`);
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

function renderResult(result) { const totalReturn = ((result.finalValue - result.invested) / Math.max(1, result.invested)) * 100; const directionLabel = totalReturn >= 0 ? '상승' : '하락'; const stabilityScore = Math.max(0, Math.min(100, Math.round(100 - Math.abs(result.mdd) * 1.25 - result.volatility * 1.5))); const profitLabel = result.cagr >= 10 ? '높은 수익성' : result.cagr >= 5 ? '보통 수익성' : '낮은 수익성'; const stabilityLabel = stabilityScore >= 70 ? `안정성 ${stabilityScore}점` : stabilityScore >= 45 ? `중간 안정성 ${stabilityScore}점` : `변동성 높음 ${stabilityScore}점`; const riskLabel = Math.abs(result.mdd) <= 15 ? '낙폭 관리 양호' : Math.abs(result.mdd) <= 30 ? '하락 구간 확인' : '큰 하락 대비 필요'; $('#result-final').textContent = won(result.finalValue); $('#result-invested').textContent = won(result.invested); $('#result-return').textContent = `총수익 ${directionLabel} ${pct(totalReturn)}`; $('#result-mdd').textContent = `최대 하락 ${pct(result.mdd)}`; $('#result-cagr').textContent = pct(result.cagr); $('#result-volatility').textContent = pct(result.volatility); $('#result-rebalances').textContent = `${result.rebalances}회`; $('#result-drawdown-range').textContent = result.drawdownRange; $('#chart-current').textContent = won(result.finalValue); $('#result-period').textContent = `최근 ${$('#period-years').value}년 · ${rebalance === 'monthly' ? '월간' : rebalance === 'quarterly' ? '분기' : '연간'} 리밸런싱`; $('#profit-rating').textContent = profitLabel; $('#profit-reading-text').textContent = `연환산 ${pct(result.cagr)} · 총수익 ${directionLabel} ${pct(totalReturn)}. 복리 기준으로 읽어보세요.`; $('#stability-rating').textContent = stabilityLabel; $('#stability-reading-text').textContent = `최대 낙폭 ${pct(result.mdd)} · 변동성 ${pct(result.volatility)}. 낮을수록 흔들림이 작습니다.`; $('#risk-reading').textContent = riskLabel; $('#risk-reading-text').textContent = Math.abs(result.mdd) > 30 ? '수익률보다 먼저 투자금이 크게 줄어드는 구간을 감당할 수 있는지 확인하세요.' : '수익률과 낙폭을 함께 보고 내 투자기간에 맞는지 판단하세요.'; $('#chart-empty')?.classList.add('is-hidden'); }

function drawChart(result) { const canvas = $('#portfolio-chart'); const ctx = canvas.getContext('2d'); const width = canvas.width; const height = canvas.height; ctx.clearRect(0, 0, width, height); const padding = { left: 18, right: 18, top: 18, bottom: 30 }; const min = Math.min(...result.equity) * .96; const max = Math.max(...result.equity) * 1.04; const range = max - min || 1; ctx.strokeStyle = '#e2e9f2'; ctx.lineWidth = 1; for(let row=1;row<5;row+=1){const y=padding.top+(height-padding.top-padding.bottom)*row/5;ctx.beginPath();ctx.moveTo(padding.left,y);ctx.lineTo(width-padding.right,y);ctx.stroke();} const point=(value,index)=>[padding.left+index/(result.equity.length-1)*(width-padding.left-padding.right),height-padding.bottom-(value-min)/range*(height-padding.top-padding.bottom)]; const gradient=ctx.createLinearGradient(0,padding.top,0,height-padding.bottom);gradient.addColorStop(0,'rgba(40,100,215,.22)');gradient.addColorStop(1,'rgba(40,100,215,0)'); ctx.beginPath(); result.equity.forEach((value,index)=>{const [x,y]=point(value,index);index?ctx.lineTo(x,y):ctx.moveTo(x,y)}); const last=point(result.equity.at(-1),result.equity.length-1);ctx.lineTo(last[0],height-padding.bottom);ctx.lineTo(padding.left,height-padding.bottom);ctx.closePath();ctx.fillStyle=gradient;ctx.fill();ctx.beginPath();result.equity.forEach((value,index)=>{const [x,y]=point(value,index);index?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.strokeStyle='#2864d7';ctx.lineWidth=3;ctx.stroke();ctx.fillStyle='#8c9bad';ctx.font='12px Manrope';ctx.fillText(result.dates[0],padding.left,height-8);ctx.fillText(result.dates.at(-1),width-85,height-8); }

$('#portfolio-chart').addEventListener('mousemove', (event) => { if(!chartState)return; const canvas=event.currentTarget;const rect=canvas.getBoundingClientRect();const ratio=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));const index=Math.round(ratio*(chartState.equity.length-1));const tooltip=$('#portfolio-tooltip');tooltip.querySelector('b').textContent=chartState.dates[index];tooltip.querySelector('strong').textContent=won(chartState.equity[index]);tooltip.querySelector('small').textContent=`누적 수익 ${pct(((chartState.equity[index]-chartState.invested)/Math.max(1,chartState.invested))*100)}`;tooltip.style.left=`${Math.min(rect.width-155,Math.max(8,event.clientX-rect.left-70))}px`;tooltip.style.top=`${Math.max(8,event.clientY-rect.top-84)}px`;tooltip.classList.add('is-visible'); });
$('#portfolio-chart').addEventListener('mouseleave', () => $('#portfolio-tooltip').classList.remove('is-visible'));
$('#guide-toggle').addEventListener('click', () => { const panel=$('#guide-panel');const isOpen=!panel.hidden;panel.hidden=isOpen;$('#guide-toggle').setAttribute('aria-expanded',String(!isOpen));$('#guide-toggle').innerHTML=isOpen?'사용 가이드 보기 <span>↓</span>':'사용 가이드 닫기 <span>↑</span>'; });
$('#rebalance-options').addEventListener('click', (event) => { const button=event.target.closest('button');if(!button)return;markManualEdit();rebalance=button.dataset.value;document.querySelectorAll('#rebalance-options button').forEach((item)=>item.classList.toggle('active',item===button)); });
$('#add-asset').addEventListener('click', () => { if(portfolio.length>=10)return;markManualEdit();const used=new Set(portfolio.map((item)=>item.ticker));const next=assetCatalog.find((item)=>!used.has(item.ticker));if(next){portfolio.push({ticker:next.ticker,weight:0});renderPortfolio();} });
$('#equal-weight').addEventListener('click', () => { markManualEdit();const weight=Math.floor(100/portfolio.length);portfolio=portfolio.map((item,index)=>({...item,weight:index===portfolio.length-1?100-weight*(portfolio.length-1):weight}));renderPortfolio(); });
$('#save-allocation').addEventListener('click', () => { localStorage.setItem('quantly-portfolio-allocation-v1',JSON.stringify({portfolio,rebalance}));$('#weight-status-text').textContent='이 포트폴리오를 저장했습니다.'; });
$('#reset-allocation').addEventListener('click', () => { markManualEdit();portfolio=structuredClone(defaults);rebalance='monthly';document.querySelectorAll('#rebalance-options button').forEach((button)=>button.classList.toggle('active',button.dataset.value==='monthly'));renderPortfolio();});
$('#run-backtest').addEventListener('click', runBacktest);
$('#initial-capital')?.addEventListener('input', updateMoneyPreviews);
$('#monthly-contribution')?.addEventListener('input', updateMoneyPreviews);
updateMoneyPreviews();

function movingAverage(values, period) { const valid = values.filter(Number.isFinite); const slice = valid.slice(-period); return slice.reduce((sum, value) => sum + value, 0) / Math.max(1, slice.length); }
function marketMetric(ticker) {
  const prices = (liveData[ticker]?.rows || []).map((row) => Number(row.price)).filter(Number.isFinite);
  if (prices.length < 2) return null;
  const latest = prices.at(-1); const prior60 = prices.at(-61) || prices[0]; const ma200 = movingAverage(prices, 200);
  const returns = prices.slice(1).map((price, index) => price / prices[index] - 1).filter(Number.isFinite);
  const avg = returns.reduce((sum, value) => sum + value, 0) / Math.max(1, returns.length);
  const variance = returns.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, returns.length);
  return { latest, recent60: (latest / prior60 - 1) * 100, year: (latest / (prices.at(-253) || prices[0]) - 1) * 100, ma200, volatility: Math.sqrt(variance) * Math.sqrt(252) * 100 };
}
function normalizeWeights(weights) {
  const entries = Object.entries(weights).filter(([, value]) => value > 0);
  const total = entries.reduce((sum, [, value]) => sum + value, 0) || 1;
  const rounded = Object.fromEntries(entries.map(([ticker, value]) => [ticker, Math.round(value / total * 100)]));
  const difference = 100 - Object.values(rounded).reduce((sum, value) => sum + value, 0);
  const first = Object.keys(rounded)[0]; if (first) rounded[first] += difference;
  return rounded;
}
function metricText(metric) {
  if (!metric) return '최신 데이터가 없어 이 자산은 자동 배분 계산에서 제외했습니다.';
  return `최근 60일 ${pct(metric.recent60)} · 1년 ${pct(metric.year)} · 200일 평균 대비 ${pct((metric.latest / Math.max(1, metric.ma200) - 1) * 100)} · 연환산 변동성 ${pct(metric.volatility)}`;
}
function renderAllocationReasons(status, metrics, cpiYoy) {
  const panel = $('#auto-allocation-reasons');
  if (!panel) return;
  const cpiText = Number.isFinite(cpiYoy) ? `최근 CPI는 전년 대비 ${cpiYoy.toFixed(1)}%로, 물가 부담을 고려해 금·현금성 자산을 조금 보강했습니다.` : '최근 CPI를 불러오지 못해 물가 조정은 적용하지 않았습니다.';
  const statusText = status === '주의' ? 'VTI가 200일 평균선 아래이고 최근 흐름도 약해 방어 자산 비중을 높인 상태입니다.' : status === '양호' ? 'VTI가 200일 평균선 위이고 최근 흐름도 양호해 성장 자산을 상대적으로 높인 상태입니다.' : '장기 추세와 단기 흐름이 엇갈려 한쪽으로 치우치지 않는 혼합 비중을 사용했습니다.';
  const reasons = [
    ['VTI', '미국 주식', '장기 성장 가능성을 담당합니다. 다만 시장 신호가 약하면 낙폭을 줄이기 위해 비중을 낮춥니다.'],
    ['TLT', '미국 장기채', '주식과 다른 움직임을 기대하는 완충 자산입니다. 금리 변화에 따라 가격이 크게 움직일 수 있어 안전자산으로 단정하지 않습니다.'],
    ['GLD', '금', '물가 상승이나 시장 불안 때 포트폴리오가 한 자산에만 묶이지 않도록 분산하는 역할입니다.'],
    ['BTC', '비트코인', '성장성과 분산 가능성을 기대할 수 있지만 변동성이 매우 커서 작은 비중으로 제한합니다. 데이터가 없으면 제외합니다.'],
    ['SHY', '현금성 자산', '하락기에 버틸 여유와 재투자 대기자금 역할입니다. 수익률보다 손실 감내와 유동성을 우선할 때 비중이 커집니다.'],
  ];
  panel.innerHTML = `<div class="auto-reasons-head"><strong>이번 배분의 이유</strong><span>최신 데이터 기준 · ${status} 신호</span></div><p class="auto-reasons-summary">${statusText} ${cpiText}</p><div class="auto-reasons-list">${reasons.filter(([ticker]) => metrics[ticker]).map(([ticker, name, reason]) => `<article><div><b>${name} · ${ticker}</b><span>${reason}</span></div><small>${metricText(metrics[ticker])}</small></article>`).join('')}</div><p class="auto-reasons-foot">이 설명은 현재 데이터로 계산한 참고용 해석입니다. 시장 상황이 바뀌거나 데이터가 갱신되면 다시 계산되며, 자동으로 매수·매도하지 않습니다.</p>`;
  panel.hidden = false;
}
function autoAllocate() {
  const metrics = Object.fromEntries(['VTI', 'TLT', 'GLD', 'SHY', 'BTC'].map((ticker) => [ticker, marketMetric(ticker)]));
  const vti = metrics.VTI; const status = vti?.latest < vti?.ma200 && vti?.recent60 < 0 ? '주의' : vti?.latest > vti?.ma200 && vti?.recent60 > 0 ? '양호' : '혼합';
  const weights = status === '주의' ? { VTI:25, TLT:30, GLD:15, BTC:5, SHY:25 } : status === '양호' ? { VTI:55, TLT:15, GLD:8, BTC:7, SHY:15 } : { VTI:40, TLT:25, GLD:10, BTC:5, SHY:20 };
  const cpiYoy = Number(macroData.cpi?.yoy);
  if (Number.isFinite(cpiYoy) && cpiYoy > 3) { weights.TLT = Math.max(0, weights.TLT - 5); weights.GLD += 3; weights.SHY += 2; }
  if (!metrics.BTC) { weights.SHY += weights.BTC || 0; delete weights.BTC; }
  else if (metrics.BTC.volatility > 60) { weights.SHY += Math.max(0, (weights.BTC || 0) - 5); weights.BTC = Math.min(weights.BTC || 0, 5); }
  const normalized = normalizeWeights(weights);
  portfolio = Object.entries(normalized).map(([ticker, weight]) => ({ ticker, weight }));
  autoAllocationActive = true;
  renderPortfolio();
  const capital = Number($('#initial-capital').value) || 0;
  const summary = portfolio.map((item) => `${asset(item.ticker).name} ${item.weight}% (${won(capital * item.weight / 100)})`).join(' · ');
  const cpiText = Number.isFinite(cpiYoy) ? `최근 CPI 전년 대비 ${cpiYoy.toFixed(1)}%` : '최근 CPI 데이터 없음';
  $('#auto-allocation-note').textContent = `데이터 기반 후보를 만들었습니다 · 시장 신호 ${status} · ${cpiText}. ${summary}. 확정 추천이 아니므로 비중과 백테스트 결과를 확인한 뒤 직접 결정하세요.`;
  $('#auto-allocation-status').textContent = '자동 배분 적용 완료 · 아래 비중을 확인한 뒤 백테스트를 실행하세요.';
  $('#auto-allocate').innerHTML = '시장 데이터로 다시 계산 <span>↻</span>';
  renderAllocationReasons(status, metrics, cpiYoy);
}
function marketSignal() {
  const stats = ['VTI', 'TLT', 'GLD', 'SHY'].map((ticker) => { const prices = (liveData[ticker]?.rows || []).map((row) => Number(row.price)).filter(Number.isFinite); const latest = prices.at(-1) || 0; const ma200 = movingAverage(prices, 200); const recent = prices.length > 60 ? (latest / prices.at(-61) - 1) * 100 : 0; return { ticker, latest, ma200, recent, stress: latest < ma200 && recent < 0 }; });
  const vti = stats.find((item) => item.ticker === 'VTI'); return { stats, vti, status: vti?.stress ? 'stress' : vti && vti.latest > vti.ma200 && vti.recent > 0 ? 'good' : 'mixed' };
}
function renderDecision(profile) {
  const signal = marketSignal(); const reserveTarget = profile.expenses * profile.emergencyMonths; const reserveGap = Math.max(0, reserveTarget - profile.cash); const monthlyBuffer = Math.max(0, profile.income - profile.expenses);
  let allocation = profile.risk === 'conservative' ? { stock:20, bond:35, gold:10, cash:35 } : profile.risk === 'growth' ? { stock:75, bond:15, gold:5, cash:5 } : { stock:50, bond:30, gold:10, cash:10 };
  if (profile.horizon <= 5) { allocation.stock -= 15; allocation.bond += 5; allocation.cash += 10; } if (signal.status === 'stress') { allocation.stock -= 15; allocation.bond += 5; allocation.cash += 10; } if (profile.debt) { allocation.stock -= 10; allocation.cash += 10; } if (reserveGap > 0) { allocation.stock -= 10; allocation.cash += 10; }
  allocation.stock = Math.max(0, allocation.stock); allocation.bond = Math.max(0, allocation.bond); allocation.gold = Math.max(0, allocation.gold); allocation.cash = Math.max(0, allocation.cash); allocation.cash += 100 - (allocation.stock + allocation.bond + allocation.gold + allocation.cash);
  const title = signal.status === 'stress' ? '방어 모드 참고' : signal.status === 'good' ? '성장 흐름 참고' : '혼합 신호 참고'; const badge = signal.status === 'stress' ? '주의' : signal.status === 'good' ? '양호' : '혼합'; const alert = reserveGap > 0 ? `목표 비상자금 ${won(reserveTarget)} 중 ${won(reserveGap)}가 부족합니다. 투자금보다 먼저 현금성 자산을 확보하는 시나리오를 우선 검토하세요.` : signal.status === 'stress' ? 'VTI가 200일 평균선 아래이고 최근 60일 흐름도 약합니다. 이것은 하락 예측이 아니라 현재 데이터가 보여주는 방어 신호입니다.' : signal.status === 'good' ? 'VTI가 200일 평균선 위이고 최근 60일 흐름도 양호합니다. 그래도 분산과 목표 비중을 유지하세요.' : '장기 추세와 단기 흐름이 엇갈립니다. 방향을 맞히기보다 분산과 정기 리밸런싱을 우선하세요.';
  const actions = []; if (reserveGap > 0) actions.push(`비상자금 ${won(reserveGap)}를 먼저 마련하고 투자 가능 금액을 다시 계산하세요.`); if (profile.debt) actions.push('고금리 부채가 있다면 추가 투자보다 상환금리와 투자 기대수익을 먼저 비교하세요.'); if (signal.status === 'stress') actions.push('전량 매도보다 신규 투자금을 3~6개월로 나누고 채권·현금 비중을 목표 범위에서 점검하세요.'); else actions.push('월 적립을 유지하고 월간 또는 분기 리밸런싱으로 목표 비중을 관리하세요.'); actions.push(`월 현금흐름은 약 ${won(monthlyBuffer)}입니다. 생활비와 가까운 돈은 변동성 자산과 분리하세요.`);
  const vtiRecent = signal.vti?.recent || 0; const vtiTrend = signal.vti ? (signal.vti.latest / Math.max(1, signal.vti.ma200) * 100 - 100).toFixed(2) : '0.00';
  $('#decision-result').innerHTML = `<div class="decision-overview"><div><div class="card-label">CURRENT DATA SIGNAL</div><h3>${title}</h3><p>VTI 최근 60일 ${pct(vtiRecent)} · 200일 평균 대비 ${vtiTrend}%</p></div><span class="regime-badge ${signal.status === 'stress' ? 'stress' : signal.status === 'mixed' ? 'mixed' : ''}">${badge}</span></div><div class="decision-alert ${reserveGap > 0 || signal.status === 'stress' ? 'stress' : signal.status === 'good' ? 'good' : ''}">${alert}</div><div class="card-label">SCENARIO ALLOCATION · EDUCATIONAL</div><div class="suggested-allocation"><div><span>분산 주식</span><strong>${allocation.stock}%</strong></div><div><span>채권</span><strong>${allocation.bond}%</strong></div><div><span>금</span><strong>${allocation.gold}%</strong></div><div><span>현금성 자산</span><strong>${allocation.cash}%</strong></div></div><div class="action-list">${actions.map((item,index)=>`<div class="action-item"><b>${index+1}</b><span>${item}</span></div>`).join('')}</div><div class="decision-source">개인 맞춤 투자자문이 아닙니다. <a href="https://www.investor.gov/introduction-investing/getting-started/asset-allocation" target="_blank" rel="noreferrer">Investor.gov 자산배분 안내</a>를 참고하고 실제 결정 전 전문가와 확인하세요.</div>`;
}
$('#profile-form')?.addEventListener('submit', (event) => { event.preventDefault(); renderDecision({ income:Number($('#monthly-income').value)||0, expenses:Number($('#monthly-expenses').value)||0, cash:Number($('#current-cash').value)||0, emergencyMonths:Number($('#emergency-months').value)||6, horizon:Number($('#goal-horizon').value)||7, risk:$('#risk-profile').value, debt:$('#high-interest-debt').checked }); });

async function loadAllocationMarketData() { try { const response = await fetch(`data/live-market.json?v=${Date.now()}`); const payload = await response.json(); liveData = payload.data || {}; macroData = payload.macro || {}; $('#data-provider').textContent = `${payload.provider} · ${new Date(payload.updatedAt).toLocaleDateString('ko-KR')} · ${payload.symbolCount || Object.keys(liveData).length}개`; if (autoAllocationActive) autoAllocate(); } catch { $('#data-provider').textContent = '데이터 연결 실패 · 데모 실행 불가'; } }
(async function init(){ await loadAllocationMarketData(); try{const saved=JSON.parse(localStorage.getItem('quantly-portfolio-allocation-v1'));if(saved?.portfolio?.length){portfolio=saved.portfolio;rebalance=saved.rebalance||'monthly';}}catch{} renderPortfolio(); window.setInterval(async () => { await loadAllocationMarketData(); }, 5 * 60 * 1000); })();

$('#auto-allocate')?.addEventListener('click', autoAllocate);
