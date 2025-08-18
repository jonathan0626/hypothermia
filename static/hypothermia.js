/* ╔════════ Hypo JS v5 ════════╗
   ╚════════════════════════════╝ */

const form         = document.getElementById('hypoForm');
const bagPreset    = document.getElementById('bagPreset');
const TbagEl       = document.getElementById('Tbag');
const kbagEl       = document.getElementById('kbag');
const msg          = document.getElementById('msg');
const overlay      = document.getElementById('resultCard');
const summary      = document.getElementById('summary');
const saveBtn      = document.getElementById('savePng');
const reBtn        = document.getElementById('reInput');
const appContent   = document.querySelector('.app-content');

// --- 台灣常用氣象局測站 ---
const CWA_STATIONS = [
  { id: "466920", name: "臺北", lat: 25.0500, lon: 121.5800 }, // 松山
  { id: "C0A540", name: "新竹", lat: 24.8187, lon: 120.9676 },
  { id: "467490", name: "臺中", lat: 24.1061, lon: 120.6109 },
  { id: "467440", name: "高雄", lat: 22.6828, lon: 120.3021 },
  { id: "467050", name: "花蓮", lat: 23.9785, lon: 121.6017 },
  { id: "467990", name: "臺東", lat: 22.7563, lon: 121.1474 },
  { id: "C0E490", name: "宜蘭", lat: 24.757, lon: 121.753 },
  { id: "467350", name: "嘉義", lat: 23.4938, lon: 120.4255 },
  { id: "467650", name: "澎湖", lat: 23.5654, lon: 119.5688 },
  { id: "467610", name: "馬祖", lat: 26.2231, lon: 119.9686 },
  { id: "467410", name: "台南", lat: 23.0000, lon: 120.2000 }, // 台南測站（安平一帶、近市區）
  { id: "C0V680", name: "屏東", lat: 22.6826, lon: 120.4861 },
  { id: "467080", name: "蘇澳", lat: 24.5976, lon: 121.8517 },
  { id: "467571", name: "金門", lat: 24.4321, lon: 118.3121 },
  { id: "467990", name: "臺東", lat: 22.7563, lon: 121.1474 },
  { id: "467110", name: "基隆", lat: 25.1354, lon: 121.7322 },
  { id: "466940", name: "板橋", lat: 25.0130, lon: 121.4648 },
  { id: "C0A880", name: "鞍部", lat: 25.0820, lon: 121.7355 },    // 陽明山鞍部
  { id: "C0A9A0", name: "淡水", lat: 25.1645, lon: 121.4386 },
  { id: "466950", name: "新屋", lat: 24.9707, lon: 121.1082 },    // 桃園西南沿海
  { id: "C0C590", name: "桃園", lat: 24.9918, lon: 121.3000 },
  { id: "C0F9A0", name: "竹子湖", lat: 25.1645, lon: 121.5444 },  // 陽明山
  { id: "C0F9N0", name: "三芝", lat: 25.2606, lon: 121.4840 },
  { id: "C0A560", name: "新店", lat: 24.9727, lon: 121.5379 },
  { id: "C0A530", name: "南港", lat: 25.0416, lon: 121.6115 },
  { id: "C0A650", name: "新莊", lat: 25.0268, lon: 121.4256 },
  { id: "C0A520", name: "士林", lat: 25.0871, lon: 121.5246 },
  { id: "C0A5C0", name: "永和", lat: 25.0114, lon: 121.5134 },
  { id: "C0A4C0", name: "三重", lat: 25.0617, lon: 121.4897 },
  { id: "C0A470", name: "林口", lat: 25.0773, lon: 121.3975 },
  { id: "467660", name: "綠島", lat: 22.6737, lon: 121.4662 },
  { id: "C0M530", name: "恆春", lat: 22.0046, lon: 120.7440 },
  { id: "467480", name: "玉山", lat: 23.4911, lon: 120.9647 },     // 高山
  { id: "467550", name: "蘭嶼", lat: 22.0347, lon: 121.5508 },
  { id: "C0T9H0", name: "埔里", lat: 23.9686, lon: 120.9715 },
  { id: "C0G650", name: "南投", lat: 23.9157, lon: 120.6847 },
  // ...
];

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // 地球半徑（公尺）
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon/2)**2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // 單位：公尺
}

function findNearestStation(lat, lon) {
  let minDist = Infinity;
  let nearest = null;
  for (const s of CWA_STATIONS) {
    const dist = getDistance(lat, lon, s.lat, s.lon);
    if (dist < minDist) {
      minDist = dist;
      nearest = {...s, dist: dist};
    }
  }
  return nearest;
}

let chart;
let currentLang = "zh-TW";

// 三個主畫面 container
const views = {
  formView:     document.getElementById('formView'),
  timelineView: document.getElementById('timelineView'),
  settingsView: document.getElementById('settingsView')
};
// 底部＋桌面導航按鈕（都要能切換頁面）
const navButtons = document.querySelectorAll('.bottom-nav button, .desktop-nav button');

// 歷史紀錄 list & 清除全部按鈕
const historyList  = document.getElementById('historyList');
const btnClearHist = document.getElementById('clearHistory');
const btnExportCsv = document.getElementById('exportCsv');
const btnShareHist = document.getElementById('shareHistory');

// 主題設定元素
const inputBgStart = document.getElementById('setting-bg-start');
const inputBgEnd   = document.getElementById('setting-bg-end');
const inputPrimary = document.getElementById('setting-primary');
const btnSaveSet   = document.getElementById('saveSettings');
const btnResetSet  = document.getElementById('resetSettings');
// 個人設定元素
const inputSettingM      = document.getElementById('setting-M');
const inputSettingWkg    = document.getElementById('setting-Wkg');
const inputSettingWshould= document.getElementById('setting-Wshould');
// 使用預設資料按鈕
const btnUsePersonal     = document.getElementById('usePersonal');

function showToast(msgOrKey, duration=2100) {
  const toast = document.getElementById('toast');
  // 檢查是否有翻譯對應 key
  const msg = translations[currentLang] && translations[currentLang][msgOrKey] ? translations[currentLang][msgOrKey] : msgOrKey;
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, duration);
}



// ---------- 初始化 ----------
document.addEventListener('DOMContentLoaded', () => {
  // 畫面切換事件
  navButtons.forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  // 載入歷史紀錄
  loadHistory();
  // 清除全部綁定
  btnClearHist.addEventListener('click', clearAllHistory);
  btnExportCsv.addEventListener('click', exportHistoryCsv);
  btnShareHist.addEventListener('click', shareHistory);
  // 載入並套用主題與個人設定
  loadSettings();
  // 使用預設資料
btnUsePersonal.addEventListener('click', () => {
  const pd = JSON.parse(localStorage.getItem('hypoPersonal') || '{}');
  if (pd.M || pd.Wkg || pd.Wshould) {
    if (pd.M)      form.querySelector('input[name="M"]').value      = pd.M;
    if (pd.Wkg)    form.querySelector('input[name="Wkg"]').value    = pd.Wkg;
    if (pd.Wshould)form.querySelector('input[name="Wshould"]').value= pd.Wshould;
    showToast('preset-ok');
  } else {
    showToast('preset-none');
  }
});


// 自動定位抓天氣
const btnGetWeather = document.getElementById('getWeather');
btnGetWeather.addEventListener('click', () => {
  if (!navigator.geolocation) {
    showToast(translations[currentLang]["weather-no-geolocation"]);
    return;
  }
  navigator.geolocation.getCurrentPosition(async pos => {
    const lat = pos.coords.latitude;
    const lon = pos.coords.longitude;

    // 1. 找最近的測站
    const nearest = findNearestStation(lat, lon);
    if (!nearest) {
      showToast(translations[currentLang]["weather-no-station"]);
      return;
    }
    const dist_km = (nearest.dist / 1000).toFixed(2);

    // 2. 查詢中央氣象局API
    const url = `https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0003-001?Authorization=CWA-9DED266F-DA54-4E76-861F-966712C48E32&stationId=${nearest.id}`;
    try {
      const resp = await fetch(url);
      const data = await resp.json();

      if (
        data &&
        data.records &&
        data.records.Station &&
        data.records.Station.length > 0
      ) {
        const station = data.records.Station[0];
        const temp = station.WeatherElement.AirTemperature;
        const wind = station.WeatherElement.WindSpeed;

        form.querySelector('input[name="Tenv_C"]').value = temp;
        form.querySelector('input[name="Vwind"]').value = wind;
        showToast(translations[currentLang]["weather-success"]);
      } else {
        showToast(translations[currentLang]["weather-no-data"]);
      }
    } catch (err) {
      showToast(translations[currentLang]["weather-fetch-fail"]);
    }
  }, err => {
    showToast(translations[currentLang]["weather-no-station"]);
  }, { enableHighAccuracy: false, timeout: 8000 });
});



});

// ---------- Preset 帶值 ----------
bagPreset.addEventListener('change', e => {
  const opt = e.target.selectedOptions[0];
  if (!opt || opt.value === 'custom' || opt.value === '') {
    TbagEl.value = '';
    kbagEl.value = '';
    return;
  }
  TbagEl.value = opt.dataset.t;
  kbagEl.value = opt.dataset.k;
});

// ---------- 表單送出 ----------
form.addEventListener('submit', async e => {
  e.preventDefault();
  hideResult();
  msg.textContent = '計算中…';

  // 取得並儲存所有輸入參數
  const formData = new FormData(form);
  const payload = {};
  formData.forEach((v, k) => {
    const num = parseFloat(v);
    payload[k] = (k === 'M') ? num / 100 : num;
  });

  try {
    const res = await fetch('/predict_hypo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    msg.textContent = '';
    drawChart(data);
    addToHistory(data, payload);
  } catch {
    msg.textContent = '連線失敗，請稍後再試';
  }
});

// ---------- 畫圖 + 顯示結果 ----------
function drawChart({ temps, times, flag8, t_loss }) {
  if (chart) chart.destroy();
chart = new Chart(
  document.getElementById('tempChart').getContext('2d'),
  {
    type: 'line',
    data: {
      labels: times,
      datasets: [{
        label: '體溫 (°C)',
        data: temps,
        borderWidth: 3,
        borderColor: '#007aff',
        backgroundColor: 'rgba(0,122,255,0.08)',
        pointRadius: 0,
        fill: true, // 底部有透明藍色
        tension: 0.36, // 曲線柔和
      }],
    },
    options: {
      responsive: true,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: '#fff',
          titleColor: '#222',
          bodyColor: '#007aff',
          borderColor: '#60a5fa',
          borderWidth: 1.5,
          padding: 12,
          caretPadding: 8,
          titleFont: { weight: 'bold', size: 16 },
          bodyFont: { size: 15 }
        },
        title: {
          display: true,
text: translations[currentLang]["chart-title"] || '預測體溫變化曲線',
          color: '#222',
          font: { size: 18, weight: 'bold', family: "'Noto Sans TC', sans-serif" },
          padding: { bottom: 16 }
        }
      },
      scales: {
        y: {
          title: { display: true, text: translations[currentLang]["chart-y-label"] || '溫度（°C）',  color: '#607d8b', font: { size: 16 } },
          min: Math.min(...temps, 34) - 1,
          grid: { color: "#e3eaf2" },
          ticks: { color: '#334155', font: { size: 14 } }
        },
        x: {
          title: { display: true, text: translations[currentLang]["chart-x-label"] || '時間（h）',  color: '#607d8b', font: { size: 16 } },
          grid: { color: "#f1f5f9" },
          ticks: { color: '#334155', font: { size: 13 }, maxTicksLimit: 7 }
        }
      },
      animation: {
        duration: 950,
        easing: 'easeOutQuart'
      }
    }
  }
);


  summary.style.color = flag8 ? '#2e7d32' : '#c62828';
summary.textContent = flag8
  ? translations[currentLang]["summary-safe"] || '八小時內不會失溫，安全風險低。'
  : (translations[currentLang]["summary-unsafe"]
      ? translations[currentLang]["summary-unsafe"].replace("{t_loss}", t_loss)
      : `預估 ${t_loss} 小時後失溫，請及早保暖！`);

    (function(){
  if (!window._faceAnim) {
    window._faceAnim = { faceState: null, tick: 0, animating: false };
  }
  const F = window._faceAnim;
  const faceDiv = document.getElementById('humanTempVis');
  if (!faceDiv) return;

  // 依據嚴重程度判斷狀態
  let faceState;
  if (flag8) {
    faceState = 'happy';
  } else if (t_loss <= 2) {
    faceState = 'cry';
  } else if (t_loss <= 4) {
    faceState = 'worry';
  } else {
    faceState = 'nervous';
  }
  if (flag8) {
  summary.classList.remove('danger');
  summary.classList.add('safe');
} else {
  summary.classList.remove('safe');
  summary.classList.add('danger');
}

  F.faceState = faceState;

  function renderFace(state, tick) {
    if (state === 'happy') {
      // 開心微笑
      return `
      <svg viewBox="0 0 80 80" width="90" height="90" style="display:block;margin:0 auto;">
        <ellipse cx="40" cy="40" rx="32" ry="32" fill="#ffeeb3" stroke="#f7b123" stroke-width="2.3"/>
        <ellipse cx="28" cy="38" rx="4" ry="6" fill="#222"/>
        <ellipse cx="52" cy="38" rx="4" ry="6" fill="#222"/>
        <path d="M32,54 Q40,60 48,54" stroke="#d96" stroke-width="2.6" fill="none"/>
      </svg>`;
    }
    if (state === 'cry') {
      // 大哭臉
      const tearX1 = 28 + Math.sin(tick/2)*1.5;
      const tearX2 = 52 + Math.cos(tick/2)*1.5;
      const jawY = 62 + Math.abs(Math.sin(tick/1.5))*2.5;
      return `
      <svg viewBox="0 0 80 80" width="90" height="90" style="display:block;margin:0 auto;">
        <ellipse cx="40" cy="40" rx="32" ry="32" fill="#b2e2ff" stroke="#3699ed" stroke-width="3"/>
        <ellipse cx="28" cy="38" rx="4.5" ry="6.2" fill="#3969b6"/>
        <ellipse cx="52" cy="38" rx="4.5" ry="6.2" fill="#3969b6"/>
        <ellipse cx="28" cy="49" rx="2.4" ry="7" fill="#72e6ff" opacity="0.85"/>
        <ellipse cx="52" cy="49" rx="2.4" ry="7" fill="#72e6ff" opacity="0.85"/>
        <!-- 嘴：大哭往下 -->
        <path d="M30,64 Q40,54 50,64" stroke="#2890e8" stroke-width="3" fill="none"/>
      </svg>`;
    }
    if (state === 'worry') {
      // 皺眉擔心
      const browY = 31 + Math.sin(tick/7)*2;
      return `
      <svg viewBox="0 0 80 80" width="90" height="90" style="display:block;margin:0 auto;">
        <ellipse cx="40" cy="40" rx="32" ry="32" fill="#e6f2ff" stroke="#8dc7f7" stroke-width="2.7"/>
        <!-- 皺眉 -->
        <path d="M24,${browY} Q32,28 40,${browY}" stroke="#7586aa" stroke-width="2.4" fill="none"/>
        <path d="M40,${browY} Q48,28 56,${browY}" stroke="#7586aa" stroke-width="2.4" fill="none"/>
        <!-- 眼睛 -->
        <ellipse cx="28" cy="38" rx="4.2" ry="5.4" fill="#333"/>
        <ellipse cx="52" cy="38" rx="4.2" ry="5.4" fill="#333"/>
        <!-- 嘴：下彎 -->
        <path d="M33,59 Q40,55 47,59" stroke="#6b6a8c" stroke-width="2.3" fill="none"/>
      </svg>`;
    }
    if (state === 'nervous') {
      // 緊張汗珠臉
      const sweatX = 60 + Math.sin(tick/5)*4;
      const sweatY = 28 + Math.abs(Math.cos(tick/4))*3;
      return `
      <svg viewBox="0 0 80 80" width="90" height="90" style="display:block;margin:0 auto;">
        <ellipse cx="40" cy="40" rx="32" ry="32" fill="#ffe4c2" stroke="#fbb14c" stroke-width="2.4"/>
        <ellipse cx="28" cy="38" rx="4" ry="6" fill="#222"/>
        <ellipse cx="52" cy="38" rx="4" ry="6" fill="#222"/>
        <!-- 嘴：直線 -->
        <rect x="33" y="57" width="14" height="3.2" rx="2" fill="#a08347" />
        <!-- 汗珠 -->
        <ellipse cx="${sweatX}" cy="${sweatY}" rx="2.5" ry="6" fill="#97d7fa" opacity="0.75"/>
      </svg>`;
    }
  }

  function animate() {
    F.tick += 1;
    faceDiv.innerHTML = renderFace(F.faceState, F.tick);
    F.animating = true;
    requestAnimationFrame(animate);
  }
  if (!F.animating) {
    F.animating = true;
    animate();
  }
})();

  showResult();
}

// ---------- 匯出 PNG ----------
saveBtn.addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = 'hypothermia.png';
  link.href = document.getElementById('tempChart').toDataURL('image/png');
  link.click();
});

// ---------- 重新輸入 ----------
reBtn.addEventListener('click', () => {
  hideResult();
  form.reset();
  bagPreset.value = '';
  msg.textContent = '';
});

// ---------- 顯示 / 隱藏 結果 ----------
function showResult() {
  overlay.classList.add('active');
  document.body.style.overflow = 'hidden';
}
function hideResult() {
  overlay.classList.remove('active');
  document.body.style.overflow = '';
}

// ---------- 畫面切換 ----------
function switchView(viewId) {
  hideResult();
  navButtons.forEach(b => b.classList.toggle('active', b.dataset.view === viewId));
  Object.entries(views).forEach(([id, el]) => {
    el.classList.toggle('active', id === viewId);
  });
  appContent.scrollTop = 0;
}

// ---------- 歷史紀錄管理 ----------
function loadHistory() {
  const hist = JSON.parse(localStorage.getItem('hypoHistory') || '[]');
  hist.forEach(item => renderHistoryItem(item));
}
function addToHistory({ flag8, t_loss }, input) {
  const entry = {
    id:    Date.now(),
    time:  new Date().toLocaleString(),
    safe:  flag8,
    hours: t_loss,
    input
  };
  const hist = JSON.parse(localStorage.getItem('hypoHistory') || '[]');
  hist.unshift(entry);
  localStorage.setItem('hypoHistory', JSON.stringify(hist.slice(0, 20)));
  renderHistoryItem(entry, true);
}
function renderHistoryItem(item, prepend = false) {
  const { id, time, safe, hours, input } = item;
const statusText = safe
  ? translations[currentLang]["history-safe"] || '安全（8 小時內不會失溫）'
  : (translations[currentLang]["history-unsafe"]
      ? translations[currentLang]["history-unsafe"].replace("{hours}", hours)
      : `預估 ${hours} 小時後可能失溫`);


  // 建立 li
  const li = document.createElement('li');
  li.dataset.id = id;

  // HTML 結構：header + details
  li.innerHTML = `
    <div class="hist-header">
      <div class="hist-text">
        <div class="hist-time">${time}</div>
        <div class="hist-status">${statusText}</div>
      </div>
      <div class="hist-actions">
        <button class="expand-btn" title="展開詳細資料">
          <span class="material-icons">expand_more</span>
        </button>
        <button class="delete-btn" title="刪除此筆">
          <span class="material-icons">close</span>
        </button>
      </div>
    </div>
    <div class="hist-details">
    <div>${translations[currentLang]["height"] || "身高"}：${(input.M*100).toFixed(1)} cm</div>
    <div>${translations[currentLang]["weight"] || "體重"}：${input.Wkg.toFixed(1)} kg</div>
    <div>${translations[currentLang]["shoulder-width"] || "肩寬"}：${input.Wshould.toFixed(2)} m</div>
    <div>${translations[currentLang]["sleep-bag-thickness-input"] || "睡袋厚度"}：${(input.Tbag*100).toFixed(1)} cm / k=${input.kbag} / ε=${input.epsi}</div>
    <div>${translations[currentLang]["initial-temp"] || "初始體溫"}：${input.T0} °C</div>
    <div>${translations[currentLang]["environment-temp"] || "環境溫度"}：${input.Tenv_C} °C</div>
    <div>${translations[currentLang]["wind-speed"] || "風速"}：${input.Vwind} m/s</div>
    </div>`;

  // 綁定「展開/收合」按鈕
  li.querySelector('.expand-btn').addEventListener('click', () => {
    li.classList.toggle('expanded');
  });

  // 綁定「刪除」按鈕
  li.querySelector('.delete-btn').addEventListener('click', () => deleteHistoryItem(id));

  // 插入到頁面
  if (prepend) historyList.prepend(li);
  else       historyList.append(li);
}

function deleteHistoryItem(id) {
  let hist = JSON.parse(localStorage.getItem('hypoHistory') || '[]');
  hist = hist.filter(item => item.id !== id);
  localStorage.setItem('hypoHistory', JSON.stringify(hist));
  const li = historyList.querySelector(`li[data-id="${id}"]`);
  if (li) li.remove();
}
function clearAllHistory() {
  if (!confirm(translations[currentLang]["confirm-clear"] || '確定要刪除所有歷史紀錄？')) return;
  localStorage.removeItem('hypoHistory');
  historyList.innerHTML = '';
}

// ---------- 主題與個人設定管理 ----------
function loadSettings() {
  // 主題
  const cfg = JSON.parse(localStorage.getItem('hypoTheme') || '{}');
  const defaults = { '--bg-start': '#061829', '--bg-end': '#020c1a', '--primary': '#007aff' };
  const theme = { ...defaults, ...cfg };
  Object.entries(theme).forEach(([varName,val]) => {
    document.documentElement.style.setProperty(varName,val);
  });
  inputBgStart.value = theme['--bg-start'];
  inputBgEnd.value   = theme['--bg-end'];
  inputPrimary.value = theme['--primary'];

  // 個人
  const pd = JSON.parse(localStorage.getItem('hypoPersonal') || '{}');
  inputSettingM.value       = pd.M || '';
  inputSettingWkg.value     = pd.Wkg || '';
  inputSettingWshould.value = pd.Wshould || '';
}

btnSaveSet.addEventListener('click', () => {
  // 儲存主題
  const newCfg = {
    '--bg-start': inputBgStart.value,
    '--bg-end':   inputBgEnd.value,
    '--primary':  inputPrimary.value
  };
  localStorage.setItem('hypoTheme', JSON.stringify(newCfg));
  // 儲存個人
  const personal = {
    M:       parseFloat(inputSettingM.value) || 0,
    Wkg:     parseFloat(inputSettingWkg.value) || 0,
    Wshould: parseFloat(inputSettingWshould.value) || 0
  };
  localStorage.setItem('hypoPersonal', JSON.stringify(personal));
  loadSettings();
  showToast('save');

});

btnResetSet.addEventListener('click', () => {
  localStorage.removeItem('hypoTheme');
  localStorage.removeItem('hypoPersonal');
  loadSettings();
  showToast('reset');
});

/* 避免 FOUC on pageshow */
window.addEventListener('pageshow', () => {
  document.body.style.overflow = '';
});

// static/hypothermia.js
const translations = {
  "zh-TW": {
    "low-temperature-risk": "低溫風險預測",
    "input-data": "輸入資料",
    "usePreset": "使用預設資料",
    "auto-fetch-weather": "自動抓取定位天氣",
    "sleep-bag-thickness": "預設睡袋厚度",
    "sleep-bag-thickness-input": "睡袋厚度 T (m)",
    "thermal-conductivity": "導熱係數 k (W/m·K)",
    "emissivity": "外放射率 ε",
    "initial-temp": "初始體溫 (°C)",
    "environment-temp": "環境溫度 (°C)",
    "wind-speed": "風速 (m/s)",
    "start-calculation": "開始計算",
    "history-records": "歷史紀錄",
    "clear-all": "清除全部",
    "re-input": "重新輸入",
    "export-png": "匯出 PNG",
    "theme-settings": "主題色設定",
    "language": "語言 / Language",
    "save-settings": "儲存設定",
    "reset-settings": "還原預設",
    "personal-info": "個人基本資料",
    "height": "身高 (cm)",
    "weight": "體重 (kg)",
    "shoulder-width": "肩寬 (m)",
    "light": "輕薄｜2 cm",
    "medium": "中厚｜5 cm",
    "thick": "加厚｜8 cm",
    "custom": "自訂",
    "background-start": "背景漸層開始色",
    "background-end": "背景漸層結束色",
    "primary-color": "主色 (按鈕、文字)",
    "please-select": "— 請選擇 —",
    "export-csv": "匯出",
    "share-history": "分享",
    "save": "已儲存設定",
    "reset": "已還原預設",
    "preset-ok": "已套用預設資料",
    "preset-none": "尚未設定預設資料",
    "no-history-export": "沒有可匯出的紀錄",
    "no-history-share": "沒有可分享的紀錄",
    "copy-success": "已複製結果，可自行貼上分享！",
    "confirm-clear": "確定要刪除所有歷史紀錄？",
    "history-safe": "安全（8 小時內不會失溫）",
    "history-unsafe": "預估 {hours} 小時後可能失溫",
    "summary-safe": "八小時內不會失溫，安全風險低。",
    "summary-unsafe": "預估 {t_loss} 小時後失溫，請及早保暖！",
    "chart-title": "預測體溫變化曲線",
    "chart-y-label": "溫度（°C）",
    "chart-x-label": "時間（h）",
    "weather-success": "成功讀取氣象局資料",
    "weather-no-data": "查無氣象局資料",
    "weather-fetch-fail": "氣象局資料讀取失敗",
    "weather-no-station": "找不到附近測站",
    "weather-no-geolocation": "瀏覽器不支援定位功能"
  },
  "en": {
    "low-temperature-risk": "Low Temperature Risk Prediction",
    "input-data": "Input Data",
    "usePreset": "Use Preset Data",
    "auto-fetch-weather": "Auto Fetch Weather Location",
    "sleep-bag-thickness": "Default Sleeping Bag Thickness",
    "sleep-bag-thickness-input": "Sleeping Bag Thickness T (m)",
    "thermal-conductivity": "Thermal Conductivity k (W/m·K)",
    "emissivity": "Emissivity ε",
    "initial-temp": "Initial Temperature (°C)",
    "environment-temp": "Environment Temperature (°C)",
    "wind-speed": "Wind Speed (m/s)",
    "start-calculation": "Start Calculation",
    "history-records": "History Records",
    "clear-all": "Clear All",
    "re-input": "Re-input",
    "export-png": "Export PNG",
    "theme-settings": "Theme Settings",
    "language": "Language",
    "save-settings": "Save Settings",
    "reset-settings": "Reset Default",
    "personal-info": "Personal Info",
    "height": "Height (cm)",
    "weight": "Weight (kg)",
    "shoulder-width": "Shoulder Width (m)",
    "light": "Light | 2 cm",
    "medium": "Medium | 5 cm",
    "thick": "Thick | 8 cm",
    "custom": "Custom",
    "background-start": "Background Gradient Start",
    "background-end": "Background Gradient End",
    "primary-color": "Primary Color (Buttons/Text)",
    "please-select": "— Please Select —",
    "export-csv": "export CSV",
    "share-history": "share",
    "save": "Settings Saved",
    "reset": "Restored Default",
    "preset-ok": "Preset data applied",
    "preset-none": "No preset data",
    "no-history-export": "No record to export",
    "no-history-share": "No record to share",
    "copy-success": "Copied! You can now paste and share it.",
    "confirm-clear": "Are you sure to delete all history records?",
    "history-safe": "Safe (No hypothermia within 8 hours)",
    "history-unsafe": "Estimated hypothermia after {hours} hours",
    "summary-safe": "No hypothermia within 8 hours, low safety risk.",
    "summary-unsafe": "Estimated hypothermia after {t_loss} hours, keep warm!",
    "chart-title": "Predicted Body Temperature Curve",
    "chart-y-label": "Temp (°C)",
    "chart-x-label": "Time (h)",
    "weather-success": "Successfully fetched CWA weather data",
    "weather-no-data": "No CWA weather data found",
    "weather-fetch-fail": "Failed to fetch CWA weather data",
    "weather-no-station": "No nearby weather station found",
    "weather-no-geolocation": "Geolocation not supported by browser"
  }
};

// 更改語言的函數
function changeLanguage(language) {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (translations[language] && translations[language][key]) {
      el.textContent = translations[language][key];
    }
  });
}

// ---------- 匯出 CSV ----------
function exportHistoryCsv() {
  const hist = JSON.parse(localStorage.getItem('hypoHistory') || '[]');
if (!hist.length) { alert(translations[currentLang]["no-history-export"] || '沒有可匯出的紀錄'); return; }

  // 先建標題列
  const header = [
    'DateTime','Safe8h','HoursTo35','Height(cm)','Weight(kg)',
    'Shoulder(m)','Tbag(m)','k','epsi','T0','Tenv','Vwind'
  ];
  const rows = hist.map(h => [
    h.time, h.safe ? 'Yes' : 'No', h.hours,
    (h.input.M*100).toFixed(1), h.input.Wkg.toFixed(1),
    h.input.Wshould.toFixed(2), h.input.Tbag,
    h.input.kbag, h.input.epsi, h.input.T0,
    h.input.Tenv_C, h.input.Vwind
  ]);

  const csv = [header, ...rows].map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = 'hypothermia_history.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- 分享 ----------
async function shareHistory() {
  const hist = JSON.parse(localStorage.getItem('hypoHistory') || '[]');
if (!hist.length) { alert(translations[currentLang]["no-history-share"] || '沒有可分享的紀錄'); return; }

  const latest = hist[0];
  const text = `
[低溫風險預測] ${latest.time}
${latest.safe ? '✔️ 8小時內安全' : `⚠️ 約 ${latest.hours} 小時後低於 35°C`}
身高${(latest.input.M*100).toFixed(0)}cm  體重${latest.input.Wkg}kg
環溫${latest.input.Tenv_C}°C  風速${latest.input.Vwind}m/s
`.trim();

  // Web Share API（行動裝置才有）
  if (navigator.share) {
    try {
      await navigator.share({ title: '低溫風險預測結果', text });
    } catch { /* 使用者取消 */ }
  } else {
    // 桌面瀏覽器：複製到剪貼簿
    await navigator.clipboard.writeText(text);
    alert('已複製結果，可自行貼上分享！');
  }
}

// 初始化語言為 zh-TW
changeLanguage('zh-TW');

// 初始設置語言
document.getElementById('setting-lang').addEventListener('change', (e) => {
  currentLang = e.target.value;
  changeLanguage(e.target.value);
});


