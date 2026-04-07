'use strict';
const express = require('express');
const os      = require('os');
const app     = express();
const PORT    = 3000;

// ═══════════════════════════════════════════════════════════
//  GLOBAL STATE
// ═══════════════════════════════════════════════════════════
const APP_START   = Date.now();
let   totalReqs   = 0;
let   totalErrors = 0;
const reqLog      = [];   // last 20 requests
const perfLog     = [];   // uptime snapshots every 30s

// ═══════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════
const fmt = {
  uptime(sec) {
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    return `${m}m ${s}s`;
  },
  bytes(b) {
    if (b >= 1e9) return (b / 1e9).toFixed(2) + ' GB';
    if (b >= 1e6) return (b / 1e6).toFixed(1) + ' MB';
    return (b / 1e3).toFixed(0) + ' KB';
  },
  pct(used, total) { return Math.round((used / total) * 100); },
};

function memInfo() {
  const tot  = os.totalmem();
  const free = os.freemem();
  const used = tot - free;
  const mu   = process.memoryUsage();
  return {
    totalGB  : (tot  / 1073741824).toFixed(2),
    freeGB   : (free / 1073741824).toFixed(2),
    usedGB   : (used / 1073741824).toFixed(2),
    usedPct  : fmt.pct(used, tot),
    heapUsed : (mu.heapUsed  / 1048576).toFixed(1),
    heapTotal: (mu.heapTotal / 1048576).toFixed(1),
    rss      : (mu.rss       / 1048576).toFixed(1),
    external : (mu.external  / 1048576).toFixed(2),
    heapPct  : fmt.pct(mu.heapUsed, mu.heapTotal),
  };
}

function cpuInfo() {
  const cpus = os.cpus();
  let idle = 0, tot = 0;
  cpus.forEach(c => {
    for (const t in c.times) tot  += c.times[t];
    idle += c.times.idle;
  });
  return {
    count  : cpus.length,
    model  : cpus[0].model,
    speed  : cpus[0].speed,
    usage  : (100 - (idle / tot) * 100).toFixed(1),
    loadAvg: os.loadavg().map(l => l.toFixed(2)),
    loadPct: Math.min(Math.round((os.loadavg()[0] / cpus.length) * 100), 100),
  };
}

function netInfo() {
  const ifaces = os.networkInterfaces();
  return Object.entries(ifaces).flatMap(([name, list]) =>
    (list || [])
      .filter(n => n.family === 'IPv4' && !n.internal)
      .map(n => ({ name, address: n.address, mac: n.mac, cidr: n.cidr }))
  );
}

function healthScore(m, c) {
  const s = Math.max(0, 100 - m.usedPct * 0.4 - parseFloat(c.usage) * 0.6);
  if (s >= 80) return { val: s.toFixed(0), label: 'Excellent', color: '#4ade80', cls: 'badge-green'  };
  if (s >= 60) return { val: s.toFixed(0), label: 'Good',      color: '#fbbf24', cls: 'badge-yellow' };
  if (s >= 40) return { val: s.toFixed(0), label: 'Fair',      color: '#fb923c', cls: 'badge-orange' };
  return             { val: s.toFixed(0), label: 'Critical',   color: '#f87171', cls: 'badge-red'    };
}

// ═══════════════════════════════════════════════════════════
//  MIDDLEWARE — request logger
// ═══════════════════════════════════════════════════════════
app.use((req, _res, next) => {
  totalReqs++;
  reqLog.unshift({
    no    : totalReqs,
    time  : new Date().toLocaleTimeString(),
    method: req.method,
    path  : req.path,
    ip    : (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '—').split(',')[0].trim(),
    ua    : (req.headers['user-agent'] || '').substring(0, 40),
  });
  if (reqLog.length > 20) reqLog.pop();
  next();
});

// periodic perf snapshot (every 30 s)
setInterval(() => {
  const m = memInfo(), c = cpuInfo();
  perfLog.push({ t: new Date().toLocaleTimeString(), mem: m.usedPct, cpu: c.usage });
  if (perfLog.length > 20) perfLog.shift();
}, 30000);

// ═══════════════════════════════════════════════════════════
//  SHARED CSS
// ═══════════════════════════════════════════════════════════
const CSS = `
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Segoe UI',Arial,sans-serif;background:#080d1a;color:#e2e8f0;min-height:100vh}
::-webkit-scrollbar{width:5px}::-webkit-scrollbar-track{background:#0f172a}::-webkit-scrollbar-thumb{background:#1e293b;border-radius:3px}

/* ── NAV ── */
.nav{position:sticky;top:0;z-index:99;background:rgba(8,13,26,.95);border-bottom:1px solid #0f172a;backdrop-filter:blur(12px);display:flex;align-items:center;justify-content:space-between;padding:0 24px;height:58px}
.nav-brand{display:flex;align-items:center;gap:8px;color:#38bdf8;font-weight:700;font-size:1rem;text-decoration:none}
.nav-links{display:flex;gap:2px;flex-wrap:wrap}
.nl{color:#475569;text-decoration:none;padding:5px 12px;border-radius:7px;font-size:.82rem;transition:all .2s}
.nl:hover,.nl.on{background:#0f172a;color:#e2e8f0}
.live-dot{background:rgba(74,222,128,.12);border:1px solid rgba(74,222,128,.4);color:#4ade80;padding:3px 10px;border-radius:20px;font-size:.72rem;animation:pulse 2s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.5}}

/* ── LAYOUT ── */
.pg{padding:28px;max-width:1300px;margin:0 auto}
.ph{margin-bottom:24px}
.ph h1{font-size:1.65rem;color:#f1f5f9;margin-bottom:3px}
.ph p{color:#374151;font-size:.87rem}

/* ── GRID ── */
.g2{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:18px}
.g3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-bottom:18px}
.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:18px}
.ga{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px;margin-bottom:18px}
@media(max-width:900px){.g2,.g3,.g4{grid-template-columns:1fr}}

/* ── CARD ── */
.card{background:#0d1117;border:1px solid #161b22;border-radius:13px;padding:18px;transition:border-color .3s,transform .2s;margin-bottom:0}
.card:hover{border-color:#21262d;transform:translateY(-1px)}
.ch{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
.ct{color:#6b7280;font-size:.72rem;text-transform:uppercase;letter-spacing:1.5px;font-weight:600}
.ci{font-size:1.25rem}

/* ── STAT ── */
.sv{font-size:1.9rem;font-weight:700;line-height:1;margin-bottom:3px}
.ss{color:#374151;font-size:.78rem}

/* ── PROGRESS ── */
.pw{margin-bottom:14px}.pw:last-child{margin-bottom:0}
.pl{display:flex;justify-content:space-between;margin-bottom:5px;font-size:.82rem;color:#6b7280}
.pb{background:#0f172a;border-radius:99px;height:7px;overflow:hidden}
.pf{height:100%;border-radius:99px;transition:width .6s ease}
.pb-blue{background:linear-gradient(90deg,#1d4ed8,#38bdf8)}
.pb-green{background:linear-gradient(90deg,#065f46,#4ade80)}
.pb-purple{background:linear-gradient(90deg,#4c1d95,#a78bfa)}
.pb-orange{background:linear-gradient(90deg,#78350f,#fb923c)}
.pb-pink{background:linear-gradient(90deg,#831843,#f472b6)}
.pb-red{background:linear-gradient(90deg,#7f1d1d,#f87171)}

/* ── BADGE ── */
.badge{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:20px;font-size:.72rem;font-weight:600}
.badge-green {background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.3);color:#4ade80}
.badge-blue  {background:rgba(56,189,248,.1);border:1px solid rgba(56,189,248,.3);color:#38bdf8}
.badge-purple{background:rgba(167,139,250,.1);border:1px solid rgba(167,139,250,.3);color:#a78bfa}
.badge-yellow{background:rgba(251,191,36,.1);border:1px solid rgba(251,191,36,.3);color:#fbbf24}
.badge-orange{background:rgba(251,146,60,.1);border:1px solid rgba(251,146,60,.3);color:#fb923c}
.badge-red   {background:rgba(248,113,113,.1);border:1px solid rgba(248,113,113,.3);color:#f87171}

/* ── INFO ROW ── */
.ir{display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid #0f172a;font-size:.85rem}
.ir:last-child{border-bottom:none}
.ik{color:#4b5563}.iv{color:#d1d5db;font-weight:500;text-align:right;max-width:62%;word-break:break-all}

/* ── TABLE ── */
.tw{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:.83rem}
thead th{background:#080d1a;color:#4b5563;text-transform:uppercase;font-size:.7rem;letter-spacing:1px;padding:9px 12px;text-align:left;border-bottom:1px solid #0f172a}
tbody td{padding:9px 12px;border-bottom:1px solid #0d1117;color:#cbd5e1}
tbody tr:last-child td{border-bottom:none}
tbody tr:hover td{background:rgba(255,255,255,.015)}

/* ── COLORS ── */
.cg{color:#4ade80}.cb{color:#38bdf8}.cp{color:#a78bfa}.cy{color:#fbbf24}.co{color:#fb923c}.cr{color:#f87171}.cw{color:#f1f5f9}.cs{color:#64748b}

/* ── SECTION LABEL ── */
.sl{color:#1e293b;font-size:.7rem;text-transform:uppercase;letter-spacing:2px;margin-bottom:12px;font-weight:700}

/* ── DIVIDER ── */
hr.dv{border:none;border-top:1px solid #0f172a;margin:16px 0}

/* ── BUTTON ── */
.btn{display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:8px;text-decoration:none;font-size:.83rem;font-weight:600;transition:all .2s;cursor:pointer;border:none}
.btn:hover{transform:translateY(-1px);opacity:.9}
.btn-pr{background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff}
.btn-su{background:linear-gradient(135deg,#059669,#047857);color:#fff}
.btn-se{background:#0d1117;border:1px solid #21262d;color:#6b7280}
.btn-se:hover{color:#e2e8f0;border-color:#374151}

/* ── FLOW ── */
.flow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;padding:12px 0}
.fn{background:#080d1a;border:1px solid #1d4ed8;border-radius:9px;padding:10px 12px;text-align:center;min-width:80px}
.fn .fni{font-size:1.2rem}
.fn .fnl{font-size:.68rem;color:#93c5fd;margin-top:3px}
.fa{color:#1d4ed8;font-size:1.3rem}

/* ── TIMELINE ── */
.tl{position:relative;padding-left:26px}
.tl::before{content:'';position:absolute;left:8px;top:0;bottom:0;width:2px;background:#0f172a}
.ti{position:relative;margin-bottom:18px}
.td{position:absolute;left:-21px;top:5px;width:10px;height:10px;border-radius:50%;border:2px solid}
.td-g{background:#4ade80;border-color:#4ade80;box-shadow:0 0 6px rgba(74,222,128,.5)}
.td-b{background:#38bdf8;border-color:#38bdf8}
.td-p{background:#a78bfa;border-color:#a78bfa}
.tt{color:#e2e8f0;font-weight:600;font-size:.88rem;margin-bottom:2px}
.tds{color:#4b5563;font-size:.8rem;line-height:1.6}

/* ── AVATAR ── */
.av{width:72px;height:72px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:1.8rem;font-weight:800;margin:0 auto 12px}
.av-a{background:linear-gradient(135deg,#7c3aed,#4f46e5)}
.av-h{background:linear-gradient(135deg,#1d4ed8,#0284c7)}
.av-p{background:linear-gradient(135deg,#065f46,#0d9488)}

/* ── GRADIENT TEXT ── */
.gt{background:linear-gradient(90deg,#38bdf8,#818cf8,#f472b6);-webkit-background-clip:text;-webkit-text-fill-color:transparent}

/* ── FOOTER ── */
.foot{text-align:center;padding:28px;border-top:1px solid #0f172a;color:#1e293b;font-size:.78rem;line-height:2.2;margin-top:30px}

/* ── CODE BLOCK ── */
.code{background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:16px;font-family:'Courier New',monospace;font-size:.8rem;color:#7dd3fc;overflow-x:auto;margin-bottom:12px;line-height:1.7}

/* ── Q&A ── */
.qa-item{margin-bottom:16px}
.qa-q{color:#38bdf8;font-weight:600;font-size:.9rem;margin-bottom:6px;display:flex;gap:8px}
.qa-a{color:#9ca3af;font-size:.85rem;line-height:1.7;padding-left:22px;border-left:2px solid #0f172a}

/* ── VIVA STEP ── */
.vstep{display:flex;gap:14px;align-items:flex-start;padding:12px 0;border-bottom:1px solid #0d1117}
.vstep:last-child{border-bottom:none}
.vnum{background:#1d4ed8;color:#fff;width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:700;flex-shrink:0}
.vtxt{color:#9ca3af;font-size:.85rem;line-height:1.6}
.vtxt strong{color:#e2e8f0}

/* ── MISTAKE ITEM ── */
.merr{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid #0d1117;font-size:.85rem;color:#9ca3af}
.merr:last-child{border-bottom:none}
.merr .mi{color:#f87171;font-size:1rem;flex-shrink:0}
.merr .mf{color:#4ade80;font-size:.78rem;margin-top:3px}
`;

// ═══════════════════════════════════════════════════════════
//  SHARED NAV
// ═══════════════════════════════════════════════════════════
const nav = (active = '') => `
<nav class="nav">
  <a href="/" class="nav-brand">☁️ AutoScale App</a>
  <div class="nav-links">
    <a href="/"          class="nl ${active==='home'      ?'on':''}">🏠 Home</a>
    <a href="/dashboard" class="nl ${active==='dashboard' ?'on':''}">📊 Dashboard</a>
    <a href="/health"    class="nl ${active==='health'    ?'on':''}">❤️ Health</a>
    <a href="/team"      class="nl ${active==='team'      ?'on':''}">👥 Team</a>
    <a href="/about"     class="nl ${active==='about'     ?'on':''}">📋 About</a>
    <a href="/aws"       class="nl ${active==='aws'       ?'on':''}">☁️ AWS</a>
    <a href="/logs"      class="nl ${active==='logs'      ?'on':''}">📜 Logs</a>
    <a href="/viva"      class="nl ${active==='viva'      ?'on':''}">🎤 Viva</a>
  </div>
  <span class="live-dot">● LIVE</span>
</nav>`;

const foot = () => `
<div class="foot">
  ☁️ AWS EC2 · ALB · Auto Scaling Group · CloudWatch &nbsp;|&nbsp; 23CSH-351 Cloud Computing &nbsp;|&nbsp; Chandigarh University © 2026<br>
  Ankit Attri (23BCS13692) &nbsp;·&nbsp; Harshit (23BCS11311) &nbsp;·&nbsp; Prahlad (23BCS11472)
</div>`;

const html = (title, active, body) => `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/>
<title>${title} — AWS Auto Scaling</title>
<style>${CSS}</style>
</head><body>${nav(active)}${body}${foot()}</body></html>`;

// ═══════════════════════════════════════════════════════════
//  ROUTE 1 — HOME
// ═══════════════════════════════════════════════════════════
app.get('/', (req, res) => {
  const m = memInfo(), c = cpuInfo();
  res.send(html('Home', 'home', `
<style>
.hero{text-align:center;padding:70px 20px 50px;background:radial-gradient(ellipse at 50% 0%,rgba(37,99,235,.12) 0%,transparent 65%)}
.hero h1{font-size:3rem;font-weight:800;line-height:1.15;margin-bottom:14px}
.hero h2{color:#374151;font-size:1.1rem;font-weight:400;margin-bottom:28px}
.hbtns{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-bottom:50px}
.strip{background:#0d1117;border:1px solid #161b22;border-radius:12px;padding:14px 24px;display:flex;gap:28px;justify-content:center;flex-wrap:wrap;max-width:760px;margin:0 auto 50px}
.si .sv2{font-size:1.05rem;font-weight:700;color:#38bdf8}.si .sl2{font-size:.68rem;color:#374151;text-transform:uppercase;margin-top:2px}
.fg{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px;max-width:1000px;margin:0 auto 50px}
.fc{background:#0d1117;border:1px solid #161b22;border-radius:12px;padding:18px;text-align:center;transition:border-color .3s,transform .2s}
.fc:hover{border-color:#21262d;transform:translateY(-3px)}
.fc .fi2{font-size:1.8rem;margin-bottom:8px}
.fc h3{color:#e2e8f0;font-size:.9rem;margin-bottom:5px}
.fc p{color:#374151;font-size:.78rem;line-height:1.6}
.tstrip{max-width:800px;margin:0 auto 50px;text-align:center}
.tcards{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;margin-top:16px}
.tc2{background:#0d1117;border:1px solid #161b22;border-radius:12px;padding:18px 22px;min-width:190px;text-align:center;transition:border-color .3s}
.tc2:hover{border-color:#21262d}
</style>
<div class="hero">
  <div style="margin-bottom:16px"><span class="badge badge-green">🟢 Instance Online &nbsp;·&nbsp; ${os.hostname()}</span></div>
  <h1 class="gt">AWS Auto Scaling</h1>
  <h2>Self-Scaling Web Application on EC2 + ALB</h2>
  <div class="hbtns">
    <a href="/dashboard" class="btn btn-pr">📊 Live Dashboard</a>
    <a href="/aws"       class="btn btn-su">☁️ AWS Architecture</a>
    <a href="/team"      class="btn btn-se">👥 Team</a>
    <a href="/viva"      class="btn btn-se">🎤 Viva Prep</a>
  </div>

  <div class="strip">
    <div class="si"><div class="sv2">${os.hostname()}</div><div class="sl2">Hostname</div></div>
    <div class="si"><div class="sv2">${process.version}</div><div class="sl2">Node.js</div></div>
    <div class="si"><div class="sv2">${m.usedPct}%</div><div class="sl2">RAM Usage</div></div>
    <div class="si"><div class="sv2">${c.count} Cores</div><div class="sl2">CPU</div></div>
    <div class="si"><div class="sv2">${fmt.uptime(process.uptime())}</div><div class="sl2">Uptime</div></div>
    <div class="si"><div class="sv2">${totalReqs}</div><div class="sl2">Requests</div></div>
    <div class="si"><div class="sv2">${os.platform().toUpperCase()}</div><div class="sl2">Platform</div></div>
  </div>
</div>

<div class="pg">
  <div class="sl">✨ Application Features</div>
  <div class="fg">
    <div class="fc"><div class="fi2">📊</div><h3>Live Dashboard</h3><p>Real-time CPU, RAM, heap, network metrics. Auto-refreshes every 5 seconds</p></div>
    <div class="fc"><div class="fi2">❤️</div><h3>Health Check</h3><p>ALB pings /health every 30s to verify instance is alive. Returns JSON status</p></div>
    <div class="fc"><div class="fi2">☁️</div><h3>AWS Architecture</h3><p>Full visual walkthrough of EC2, AMI, ALB, ASG, CloudWatch stack</p></div>
    <div class="fc"><div class="fi2">📜</div><h3>Request Logs</h3><p>Live log of last 20 requests with method, IP, path and timestamp</p></div>
    <div class="fc"><div class="fi2">🎤</div><h3>Viva Q&amp;A</h3><p>20 viva questions with detailed answers + demo steps + common mistakes</p></div>
    <div class="fc"><div class="fi2">👥</div><h3>Team Dashboard</h3><p>Member profiles, roll numbers, individual tasks and project summary</p></div>
    <div class="fc"><div class="fi2">🔁</div><h3>Auto Scaling</h3><p>CPU &gt; 50% → new instance. CPU drops → terminate. Min:1 Des:2 Max:4</p></div>
    <div class="fc"><div class="fi2">📈</div><h3>Perf Snapshots</h3><p>Periodic memory and CPU snapshots stored in memory for trend display</p></div>
  </div>

  <div class="tstrip">
    <div class="sl" style="text-align:center">👨‍💻 Project Team — Chandigarh University</div>
    <div class="tcards">
      <div class="tc2">
        <div class="av av-a" style="width:52px;height:52px;font-size:1.2rem">A</div>
        <div style="color:#e2e8f0;font-weight:700;font-size:.95rem">Ankit Attri</div>
        <div style="color:#374151;font-size:.78rem;margin:3px 0">23BCS13692</div>
        <span class="badge badge-purple">Backend + App Dev</span>
      </div>
      <div class="tc2">
        <div class="av av-h" style="width:52px;height:52px;font-size:1.2rem">H</div>
        <div style="color:#e2e8f0;font-weight:700;font-size:.95rem">Harshit</div>
        <div style="color:#374151;font-size:.78rem;margin:3px 0">23BCS11311</div>
        <span class="badge badge-blue">AWS Setup + EC2</span>
      </div>
      <div class="tc2">
        <div class="av av-p" style="width:52px;height:52px;font-size:1.2rem">P</div>
        <div style="color:#e2e8f0;font-weight:700;font-size:.95rem">Prahlad</div>
        <div style="color:#374151;font-size:.78rem;margin:3px 0">23BCS11472</div>
        <span class="badge badge-green">Scaling + Monitor</span>
      </div>
    </div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 2 — LIVE DASHBOARD
// ═══════════════════════════════════════════════════════════
app.get('/dashboard', (req, res) => {
  const m = memInfo(), c = cpuInfo(), n = netInfo();
  const sc = healthScore(m, c);
  const appUp = Math.floor((Date.now() - APP_START) / 1000);

  res.send(html('Dashboard', 'dashboard', `
<meta http-equiv="refresh" content="5"/>
<div class="pg">
  <div class="ph" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
    <div><h1>⚡ Live Dashboard</h1><p>Auto-refreshing every 5 seconds &nbsp;·&nbsp; ${new Date().toLocaleString()}</p></div>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <span class="badge badge-green">● AUTO REFRESH</span>
      <span class="badge ${sc.cls}">${sc.label} ${sc.val}/100</span>
    </div>
  </div>

  <!-- ROW 1: 4 STAT CARDS -->
  <div class="g4">
    <div class="card"><div class="ch"><span class="ct">Uptime</span><span class="ci">⏱️</span></div><div class="sv cg">${fmt.uptime(process.uptime())}</div><div class="ss">Process running time</div></div>
    <div class="card"><div class="ch"><span class="ct">Requests</span><span class="ci">📡</span></div><div class="sv cb">${totalReqs}</div><div class="ss">Total served since start</div></div>
    <div class="card"><div class="ch"><span class="ct">RAM</span><span class="ci">💾</span></div><div class="sv cp">${m.usedPct}%</div><div class="ss">${m.usedGB} / ${m.totalGB} GB</div></div>
    <div class="card"><div class="ch"><span class="ct">CPU Cores</span><span class="ci">⚙️</span></div><div class="sv cy">${c.count}</div><div class="ss">${c.speed} MHz · ${c.usage}% load</div></div>
  </div>

  <!-- ROW 2: 4 MORE STAT CARDS -->
  <div class="g4">
    <div class="card"><div class="ch"><span class="ct">Heap Used</span><span class="ci">🧠</span></div><div class="sv co">${m.heapUsed} MB</div><div class="ss">of ${m.heapTotal} MB total heap</div></div>
    <div class="card"><div class="ch"><span class="ct">RSS Memory</span><span class="ci">📦</span></div><div class="sv cb">${m.rss} MB</div><div class="ss">Resident Set Size</div></div>
    <div class="card"><div class="ch"><span class="ct">Load Avg 1m</span><span class="ci">📈</span></div><div class="sv ${parseFloat(c.loadAvg[0]) > c.count ? 'cr' : 'cg'}">${c.loadAvg[0]}</div><div class="ss">5m: ${c.loadAvg[1]} · 15m: ${c.loadAvg[2]}</div></div>
    <div class="card"><div class="ch"><span class="ct">App Uptime</span><span class="ci">🚀</span></div><div class="sv cg">${fmt.uptime(appUp)}</div><div class="ss">Since app restart</div></div>
  </div>

  <!-- ROW 3: Progress + Memory + CPU -->
  <div class="g3">
    <div class="card">
      <div class="ch"><span class="ct">📈 Resource Usage</span></div>
      <div class="pw"><div class="pl"><span>RAM System</span><span>${m.usedGB} GB / ${m.totalGB} GB (${m.usedPct}%)</span></div><div class="pb"><div class="pf pb-blue" style="width:${m.usedPct}%"></div></div></div>
      <div class="pw"><div class="pl"><span>Heap Memory</span><span>${m.heapUsed} / ${m.heapTotal} MB (${m.heapPct}%)</span></div><div class="pb"><div class="pf pb-green" style="width:${m.heapPct}%"></div></div></div>
      <div class="pw"><div class="pl"><span>RSS Memory</span><span>${m.rss} MB</span></div><div class="pb"><div class="pf pb-purple" style="width:${Math.min(parseFloat(m.rss)/512*100,100).toFixed(0)}%"></div></div></div>
      <div class="pw"><div class="pl"><span>CPU Load 1m</span><span>${c.loadAvg[0]} / ${c.count} cores (${c.loadPct}%)</span></div><div class="pb"><div class="pf pb-orange" style="width:${c.loadPct}%"></div></div></div>
      <div class="pw"><div class="pl"><span>CPU Load 5m</span><span>${c.loadAvg[1]}</span></div><div class="pb"><div class="pf pb-pink" style="width:${Math.min(parseFloat(c.loadAvg[1])/c.count*100,100).toFixed(0)}%"></div></div></div>
    </div>

    <div class="card">
      <div class="ch"><span class="ct">🧠 Memory Breakdown</span></div>
      <div class="ir"><span class="ik">Total RAM</span><span class="iv cw">${m.totalGB} GB</span></div>
      <div class="ir"><span class="ik">Used RAM</span><span class="iv co">${m.usedGB} GB (${m.usedPct}%)</span></div>
      <div class="ir"><span class="ik">Free RAM</span><span class="iv cg">${m.freeGB} GB</span></div>
      <div class="ir"><span class="ik">Heap Used</span><span class="iv cb">${m.heapUsed} MB</span></div>
      <div class="ir"><span class="ik">Heap Total</span><span class="iv">${m.heapTotal} MB</span></div>
      <div class="ir"><span class="ik">RSS</span><span class="iv cp">${m.rss} MB</span></div>
      <div class="ir"><span class="ik">External</span><span class="iv cs">${m.external} MB</span></div>
    </div>

    <div class="card">
      <div class="ch"><span class="ct">⚙️ CPU Details</span></div>
      <div class="ir"><span class="ik">Model</span><span class="iv" style="font-size:.75rem">${c.model}</span></div>
      <div class="ir"><span class="ik">Cores</span><span class="iv cy">${c.count}</span></div>
      <div class="ir"><span class="ik">Speed</span><span class="iv">${c.speed} MHz</span></div>
      <div class="ir"><span class="ik">Usage</span><span class="iv co">${c.usage}%</span></div>
      <div class="ir"><span class="ik">Load 1m</span><span class="iv">${c.loadAvg[0]}</span></div>
      <div class="ir"><span class="ik">Load 5m</span><span class="iv">${c.loadAvg[1]}</span></div>
      <div class="ir"><span class="ik">Load 15m</span><span class="iv">${c.loadAvg[2]}</span></div>
    </div>
  </div>

  <!-- ROW 4: Server + App + Network -->
  <div class="g3">
    <div class="card">
      <div class="ch"><span class="ct">🖥️ Server Info</span></div>
      <div class="ir"><span class="ik">Hostname</span><span class="iv cb">${os.hostname()}</span></div>
      <div class="ir"><span class="ik">Platform</span><span class="iv">${os.platform()}</span></div>
      <div class="ir"><span class="ik">Architecture</span><span class="iv">${os.arch()}</span></div>
      <div class="ir"><span class="ik">OS Uptime</span><span class="iv cg">${fmt.uptime(os.uptime())}</span></div>
      <div class="ir"><span class="ik">Server Time</span><span class="iv">${new Date().toLocaleTimeString()}</span></div>
      <div class="ir"><span class="ik">Date</span><span class="iv">${new Date().toLocaleDateString()}</span></div>
    </div>

    <div class="card">
      <div class="ch"><span class="ct">📦 Application Info</span></div>
      <div class="ir"><span class="ik">App Name</span><span class="iv cw">autoscale-app</span></div>
      <div class="ir"><span class="ik">Version</span><span class="iv">1.0.0</span></div>
      <div class="ir"><span class="ik">Node.js</span><span class="iv cg">${process.version}</span></div>
      <div class="ir"><span class="ik">Framework</span><span class="iv">Express.js</span></div>
      <div class="ir"><span class="ik">PID</span><span class="iv">${process.pid}</span></div>
      <div class="ir"><span class="ik">Port</span><span class="iv">:${PORT}</span></div>
      <div class="ir"><span class="ik">Status</span><span class="iv"><span class="badge badge-green">🟢 Healthy</span></span></div>
    </div>

    <div class="card">
      <div class="ch"><span class="ct">🌐 Network</span></div>
      ${n.length
        ? n.map(x => `
          <div style="margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid #0f172a">
            <div style="color:#e2e8f0;font-weight:600;font-size:.85rem;margin-bottom:3px">${x.name}</div>
            <div style="color:#38bdf8;font-size:.82rem">${x.address}</div>
            <div style="color:#1e293b;font-size:.75rem">${x.mac}</div>
          </div>`).join('')
        : `<div style="color:#374151;text-align:center;padding:20px;font-size:.85rem">Running locally<br>No external interfaces</div>`}
    </div>
  </div>

  <!-- AWS Status Strip -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">☁️ AWS Component Status</span><span class="badge badge-green">All Operational</span></div>
    <div class="g4">
      <div style="text-align:center;padding:10px"><div style="font-size:1.6rem;margin-bottom:6px">⚖️</div><div class="cb" style="font-weight:600;font-size:.85rem">ALB</div><div class="cs" style="font-size:.72rem;margin:3px 0">Port 80 → 3000</div><span class="badge badge-green">Active</span></div>
      <div style="text-align:center;padding:10px"><div style="font-size:1.6rem;margin-bottom:6px">🖥️</div><div class="cb" style="font-weight:600;font-size:.85rem">EC2 t2.micro</div><div class="cs" style="font-size:.72rem;margin:3px 0">Amazon Linux 2</div><span class="badge badge-blue">Running</span></div>
      <div style="text-align:center;padding:10px"><div style="font-size:1.6rem;margin-bottom:6px">🔁</div><div class="cp" style="font-weight:600;font-size:.85rem">Auto Scaling</div><div class="cs" style="font-size:.72rem;margin:3px 0">Min:1 Des:2 Max:4</div><span class="badge badge-purple">Enabled</span></div>
      <div style="text-align:center;padding:10px"><div style="font-size:1.6rem;margin-bottom:6px">📈</div><div class="cy" style="font-weight:600;font-size:.85rem">CloudWatch</div><div class="cs" style="font-size:.72rem;margin:3px 0">CPU Target: 50%</div><span class="badge badge-yellow">Monitoring</span></div>
    </div>
  </div>

  <!-- Request Log -->
  <div class="card">
    <div class="ch"><span class="ct">📜 Live Request Log</span><a href="/logs" class="btn btn-se" style="font-size:.75rem;padding:4px 10px">View All →</a></div>
    <div class="tw">
      <table>
        <thead><tr><th>#</th><th>Time</th><th>Method</th><th>Path</th><th>IP</th></tr></thead>
        <tbody>
          ${reqLog.slice(0,8).map(r => `
            <tr>
              <td class="cs">${r.no}</td>
              <td class="cs">${r.time}</td>
              <td style="color:${r.method==='GET'?'#4ade80':'#fbbf24'};font-weight:600">${r.method}</td>
              <td class="cb">${r.path}</td>
              <td class="cs" style="font-size:.75rem">${r.ip}</td>
            </tr>`).join('')}
          ${reqLog.length===0 ? '<tr><td colspan="5" style="color:#1e293b;text-align:center;padding:16px">No requests logged yet</td></tr>' : ''}
        </tbody>
      </table>
    </div>
  </div>

  <!-- Perf Snapshots -->
  ${perfLog.length > 0 ? `
  <div class="card" style="margin-top:18px">
    <div class="ch"><span class="ct">📊 Performance Snapshots (every 30s)</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>Time</th><th>RAM %</th><th>CPU %</th></tr></thead>
        <tbody>
          ${perfLog.map(p => `<tr><td class="cs">${p.t}</td><td class="co">${p.mem}%</td><td class="cy">${p.cpu}%</td></tr>`).join('')}
        </tbody>
      </table>
    </div>
  </div>` : ''}

</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 3 — HEALTH (AWS ALB uses this)
// ═══════════════════════════════════════════════════════════
app.get('/health', (req, res) => {
  const m = memInfo(), c = cpuInfo();
  res.status(200).json({
    status      : 'healthy',
    uptime      : fmt.uptime(process.uptime()),
    hostname    : os.hostname(),
    timestamp   : new Date().toISOString(),
    requests    : totalReqs,
    memory      : { heapUsed:`${m.heapUsed} MB`, heapTotal:`${m.heapTotal} MB`, systemUsed:`${m.usedPct}%`, rss:`${m.rss} MB` },
    cpu         : { cores:c.count, model:c.model, speed:`${c.speed} MHz`, loadAvg:c.loadAvg },
    node        : process.version,
    platform    : `${os.platform()} ${os.arch()}`,
    pid         : process.pid,
    project     : 'AWS Auto Scaling — Cloud Computing 2026',
    university  : 'Chandigarh University',
    course      : '23CSH-351',
    team        : ['Ankit Attri 23BCS13692','Harshit 23BCS11311','Prahlad 23BCS11472'],
    aws         : { service:'EC2+ALB+ASG', policy:'CPU Target 50%', min:1, desired:2, max:4 },
  });
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 4 — TEAM
// ═══════════════════════════════════════════════════════════
app.get('/team', (req, res) => {
  res.send(html('Team', 'team', `
<div class="pg">
  <div class="ph" style="text-align:center">
    <h1>👥 Project Team</h1>
    <p>23CSH-351 Cloud Computing · B.Tech CSE 2023 · Chandigarh University</p>
  </div>

  <div style="display:flex;gap:20px;justify-content:center;flex-wrap:wrap;margin-bottom:28px">

    <!-- ANKIT -->
    <div class="card" style="width:300px">
      <div style="text-align:center;margin-bottom:18px">
        <div class="av av-a">A</div>
        <div style="color:#f1f5f9;font-size:1.15rem;font-weight:700">Ankit Attri</div>
        <div class="cs" style="font-size:.8rem;margin:4px 0">23BCS13692</div>
        <span class="badge badge-purple">Member 1 — Backend Dev</span>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;margin-bottom:16px">
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cb" style="font-weight:700">8</div><div class="cs" style="font-size:.68rem">Routes</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cp" style="font-weight:700">2k+</div><div class="cs" style="font-size:.68rem">Lines</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cg" style="font-weight:700">✅</div><div class="cs" style="font-size:.68rem">Done</div></div>
      </div>
      <div>
        ${['Node.js Express App Development','/ Home page with all features','/health endpoint for AWS ALB','/dashboard — real-time metrics','/team /about /aws /logs /viva pages','PM2 process management setup','Middleware — request logger','GitHub repo + README'].map(t => `<div style="display:flex;gap:8px;padding:7px 0;border-bottom:1px solid #0d1117;font-size:.82rem;color:#6b7280"><span style="color:#4ade80">✅</span>${t}</div>`).join('')}
      </div>
    </div>

    <!-- HARSHIT -->
    <div class="card" style="width:300px">
      <div style="text-align:center;margin-bottom:18px">
        <div class="av av-h">H</div>
        <div style="color:#f1f5f9;font-size:1.15rem;font-weight:700">Harshit</div>
        <div class="cs" style="font-size:.8rem;margin:4px 0">23BCS11311</div>
        <span class="badge badge-blue">Member 2 — AWS Setup</span>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;margin-bottom:16px">
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cb" style="font-weight:700">5</div><div class="cs" style="font-size:.68rem">AWS Tasks</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cb" style="font-weight:700">EC2</div><div class="cs" style="font-size:.68rem">Primary</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cg" style="font-weight:700">✅</div><div class="cs" style="font-size:.68rem">Done</div></div>
      </div>
      <div>
        ${['EC2 Launch — Amazon Linux 2 t2.micro','Security Group: ports 22 / 80 / 3000','SSH + install Node.js Git PM2','Deploy app + pm2 startup + pm2 save','Create AMI (AutoScaleApp-v1)','Create Launch Template','Create Target Group port 3000 + /health','Create Application Load Balancer'].map(t => `<div style="display:flex;gap:8px;padding:7px 0;border-bottom:1px solid #0d1117;font-size:.82rem;color:#6b7280"><span style="color:#4ade80">✅</span>${t}</div>`).join('')}
      </div>
    </div>

    <!-- PRAHLAD -->
    <div class="card" style="width:300px">
      <div style="text-align:center;margin-bottom:18px">
        <div class="av av-p">P</div>
        <div style="color:#f1f5f9;font-size:1.15rem;font-weight:700">Prahlad</div>
        <div class="cs" style="font-size:.8rem;margin:4px 0">23BCS11472</div>
        <span class="badge badge-green">Member 3 — Scaling</span>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;margin-bottom:16px">
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cg" style="font-weight:700">ASG</div><div class="cs" style="font-size:.68rem">Primary</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cg" style="font-weight:700">50%</div><div class="cs" style="font-size:.68rem">CPU Trigger</div></div>
        <div style="background:#080d1a;border:1px solid #0f172a;border-radius:8px;padding:8px 12px;text-align:center"><div class="cg" style="font-weight:700">✅</div><div class="cs" style="font-size:.68rem">Done</div></div>
      </div>
      <div>
        ${['Create Auto Scaling Group (ASG)','Attach ALB to Auto Scaling Group','Set Min:1 Desired:2 Max:4','Target Tracking Policy — CPU 50%','Install stress + load testing','Apache Bench (ab) external test','CloudWatch metrics + screenshots','Viva documentation + demo prep'].map(t => `<div style="display:flex;gap:8px;padding:7px 0;border-bottom:1px solid #0d1117;font-size:.82rem;color:#6b7280"><span style="color:#4ade80">✅</span>${t}</div>`).join('')}
      </div>
    </div>

  </div>

  <!-- Work Summary Table -->
  <div class="card">
    <div class="ch"><span class="ct">📊 Project Work Summary</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>Member</th><th>Roll No</th><th>Phase</th><th>Key Deliverables</th><th>Status</th></tr></thead>
        <tbody>
          <tr><td class="cp" style="font-weight:700">Ankit Attri</td><td>23BCS13692</td><td>Phase 1</td><td>Node.js App, All Routes, PM2, GitHub Push</td><td><span class="badge badge-green">✅ Complete</span></td></tr>
          <tr><td class="cb" style="font-weight:700">Harshit</td><td>23BCS11311</td><td>Phase 2–6</td><td>EC2, AMI, Launch Template, ALB, Target Group</td><td><span class="badge badge-green">✅ Complete</span></td></tr>
          <tr><td class="cg" style="font-weight:700">Prahlad</td><td>23BCS11472</td><td>Phase 7–10</td><td>ASG, Scaling Policy, Load Testing, CloudWatch</td><td><span class="badge badge-green">✅ Complete</span></td></tr>
        </tbody>
      </table>
    </div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 5 — ABOUT
// ═══════════════════════════════════════════════════════════
app.get('/about', (req, res) => {
  res.send(html('About', 'about', `
<div class="pg">
  <div class="ph"><h1>📋 Project Overview</h1><p>Auto-Scaling Web App on AWS · 23CSH-351 Cloud Computing · Chandigarh University 2026</p></div>

  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">🎯 Objective</span></div>
    <p style="color:#6b7280;line-height:1.9;font-size:.88rem">
      Build a production-grade self-scaling web application that automatically adds or removes EC2 server instances based on CPU utilization.
      The system uses <strong style="color:#38bdf8">AWS EC2</strong> for compute,
      <strong style="color:#38bdf8">Application Load Balancer (ALB)</strong> to distribute traffic evenly,
      <strong style="color:#38bdf8">Auto Scaling Group</strong> to manage instance count dynamically, and
      <strong style="color:#38bdf8">CloudWatch</strong> to trigger scaling when CPU exceeds 50%.
      When CPU drops, instances are automatically terminated to save cost.
    </p>
  </div>

  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">☁️ Architecture Flow</span></div>
    <div class="flow">
      <div class="fn"><div class="fni">👤</div><div class="fnl">User</div></div>
      <div class="fa">→</div>
      <div class="fn"><div class="fni">🌐</div><div class="fnl">Internet</div></div>
      <div class="fa">→</div>
      <div class="fn"><div class="fni">⚖️</div><div class="fnl">ALB :80</div></div>
      <div class="fa">→</div>
      <div class="fn"><div class="fni">🎯</div><div class="fnl">Target Group :3000</div></div>
      <div class="fa">→</div>
      <div class="fn"><div class="fni">🖥️</div><div class="fnl">EC2 × N</div></div>
      <div class="fa">↕</div>
      <div class="fn"><div class="fni">📈</div><div class="fnl">CloudWatch</div></div>
      <div class="fa">→</div>
      <div class="fn"><div class="fni">🔁</div><div class="fnl">Auto Scale</div></div>
    </div>
  </div>

  <div class="g2">
    <div class="card">
      <div class="ch"><span class="ct">📝 Project Steps</span></div>
      <div class="tl">
        ${[
          ['p','Phase 1 — Build Node.js App','Express routes: / /health /dashboard /team /about /aws /logs /viva. PM2 + GitHub.'],
          ['b','Phase 2 — Launch EC2','Amazon Linux 2, t2.micro. Security Group: ports 22, 80, 3000.'],
          ['b','Phase 3 — Deploy App','SSH, install Node+Git, git clone, npm install, pm2 start + save.'],
          ['b','Phase 4 — Create AMI','Snapshot running EC2 as image AutoScaleApp-v1. Scaling template.'],
          ['b','Phase 5 — Launch Template','AMI + instance type + SG packaged as reusable template.'],
          ['b','Phase 6 — ALB Setup','Internet-facing ALB port 80. Target Group port 3000, /health check.'],
          ['g','Phase 7 — Auto Scaling Group','ASG with Launch Template. Attach ALB. Min:1 Des:2 Max:4.'],
          ['g','Phase 8 — Scaling Policy','Target Tracking: Average CPU 50%. Scale-out and scale-in auto.'],
          ['g','Phase 9 — Load Testing','stress --cpu 4 --timeout 300. Apache Bench ab -n 10000 -c 200.'],
          ['g','Phase 10 — CloudWatch Monitor','View CPU graphs + instance count change. Screenshot for viva.'],
        ].map(([c,t,d]) => `<div class="ti"><div class="td td-${c}"></div><div class="tt">${t}</div><div class="tds">${d}</div></div>`).join('')}
      </div>
    </div>

    <div class="card">
      <div class="ch"><span class="ct">🛠️ Technologies</span></div>
      ${[
        ['Node.js v22','Runtime environment','cg'],
        ['Express.js','Web framework','cb'],
        ['PM2','Process manager (background)','cp'],
        ['AWS EC2','Virtual servers (t2.micro)','cy'],
        ['Amazon Linux 2','OS for EC2 instances','co'],
        ['AMI','EC2 snapshot / scaling template','cb'],
        ['Launch Template','Instance config for ASG','cp'],
        ['ALB','Application Load Balancer (port 80)','cg'],
        ['Target Group','Routes ALB → EC2 port 3000','cy'],
        ['Auto Scaling Group','Manages instance count','cg'],
        ['CloudWatch','Monitors CPU, triggers scaling','co'],
        ['stress tool','CPU load generator for testing','cr'],
        ['Apache Bench (ab)','HTTP load generator','cb'],
        ['Git + GitHub','Source control + deployment','cp'],
      ].map(([n,d,c]) => `
        <div class="ir">
          <span class="ik">${n}</span>
          <span class="iv ${c}" style="font-size:.78rem">${d}</span>
        </div>`).join('')}
    </div>
  </div>

  <!-- Scaling Logic Explained -->
  <div class="card">
    <div class="ch"><span class="ct">🔁 How Auto Scaling Works</span></div>
    <div class="g3">
      <div style="text-align:center;padding:16px;background:#080d1a;border-radius:10px;border:1px solid #0f172a">
        <div style="font-size:2rem;margin-bottom:8px">📈</div>
        <div class="cr" style="font-weight:700;font-size:1rem;margin-bottom:6px">Scale OUT</div>
        <div class="cs" style="font-size:.8rem;line-height:1.7">CPU average &gt; 50%<br>for 3 data points (3 min)<br>→ Launch new EC2<br>→ Up to Max: 4</div>
      </div>
      <div style="text-align:center;padding:16px;background:#080d1a;border-radius:10px;border:1px solid #0f172a">
        <div style="font-size:2rem;margin-bottom:8px">🎯</div>
        <div class="cy" style="font-weight:700;font-size:1rem;margin-bottom:6px">Target: 50%</div>
        <div class="cs" style="font-size:.8rem;line-height:1.7">CloudWatch checks every 60s<br>Target Tracking Policy<br>AWS manages threshold<br>automatically</div>
      </div>
      <div style="text-align:center;padding:16px;background:#080d1a;border-radius:10px;border:1px solid #0f172a">
        <div style="font-size:2rem;margin-bottom:8px">📉</div>
        <div class="cg" style="font-weight:700;font-size:1rem;margin-bottom:6px">Scale IN</div>
        <div class="cs" style="font-size:.8rem;line-height:1.7">CPU average &lt; 50%<br>Cooldown period ends<br>→ Terminate instance<br>→ Down to Min: 1</div>
      </div>
    </div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 6 — AWS ARCHITECTURE
// ═══════════════════════════════════════════════════════════
app.get('/aws', (req, res) => {
  res.send(html('AWS Architecture', 'aws', `
<div class="pg">
  <div class="ph"><h1>☁️ AWS Architecture</h1><p>Complete infrastructure breakdown for the Auto Scaling project</p></div>

  <!-- Component Cards -->
  <div class="sl">🔧 AWS Components</div>
  <div class="ga">
    ${[
      ['⚖️','Application Load Balancer','ALB','Distributes incoming HTTP traffic across multiple EC2 instances. Listens on port 80. Health checks every 30s on /health.','badge-blue'],
      ['🎯','Target Group','TG','Logical group of EC2 instances that ALB forwards to. Port 3000. Health check path /health. Threshold: 2 healthy checks.','badge-green'],
      ['🖥️','EC2 Instance','t2.micro','Amazon Linux 2 virtual server. 1 vCPU, 1 GB RAM. Runs Node.js app with PM2. Free tier eligible.','badge-blue'],
      ['📦','Amazon AMI','Image','Snapshot of configured EC2 instance with app installed. Used as template for launching identical new instances during scale-out.','badge-purple'],
      ['📄','Launch Template','LT','Defines instance config: AMI, type, SG, key pair. ASG uses this to launch new instances automatically.','badge-yellow'],
      ['🔁','Auto Scaling Group','ASG','Manages fleet of EC2 instances. Min:1 Desired:2 Max:4. Attached to ALB. Replaces unhealthy instances automatically.','badge-green'],
      ['📈','CloudWatch','CW','Collects CPU metrics every 60s. Triggers scaling policy when threshold crossed. Provides graphs for monitoring.','badge-orange'],
      ['🔒','Security Group','SG','Virtual firewall. Inbound: SSH(22) HTTP(80) TCP(3000). Outbound: All traffic. Attached to EC2 instances.','badge-red'],
    ].map(([icon,name,short,desc,badge]) => `
      <div class="card">
        <div style="text-align:center;margin-bottom:12px">
          <div style="font-size:2rem;margin-bottom:6px">${icon}</div>
          <div style="color:#e2e8f0;font-weight:700;font-size:.9rem">${name}</div>
          <div style="margin-top:6px"><span class="badge ${badge}">${short}</span></div>
        </div>
        <div style="color:#4b5563;font-size:.78rem;line-height:1.7;text-align:center">${desc}</div>
      </div>`).join('')}
  </div>

  <!-- Security Group Table -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">🔒 Security Group Rules</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>Direction</th><th>Port</th><th>Protocol</th><th>Source/Dest</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td><span class="badge badge-blue">Inbound</span></td><td class="cy">22</td><td>SSH</td><td>Your IP</td><td class="cs">Terminal access to EC2</td></tr>
          <tr><td><span class="badge badge-blue">Inbound</span></td><td class="cy">80</td><td>HTTP</td><td>0.0.0.0/0</td><td class="cs">Web traffic via ALB</td></tr>
          <tr><td><span class="badge badge-blue">Inbound</span></td><td class="cy">3000</td><td>Custom TCP</td><td>0.0.0.0/0</td><td class="cs">Node.js app port</td></tr>
          <tr><td><span class="badge badge-green">Outbound</span></td><td class="cg">All</td><td>All</td><td>0.0.0.0/0</td><td class="cs">All outbound traffic</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- ASG Config Table -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">🔁 Auto Scaling Group Configuration</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>Setting</th><th>Value</th><th>Explanation</th></tr></thead>
        <tbody>
          <tr><td class="cs">Min Instances</td><td class="cg" style="font-weight:700">1</td><td class="cs">Always at least 1 instance running</td></tr>
          <tr><td class="cs">Desired Instances</td><td class="cb" style="font-weight:700">2</td><td class="cs">Normal operating state</td></tr>
          <tr><td class="cs">Max Instances</td><td class="cr" style="font-weight:700">4</td><td class="cs">Never exceeds 4 (cost control)</td></tr>
          <tr><td class="cs">Policy Type</td><td class="cp" style="font-weight:700">Target Tracking</td><td class="cs">AWS manages scaling automatically</td></tr>
          <tr><td class="cs">Metric</td><td class="cy" style="font-weight:700">Avg CPU Utilization</td><td class="cs">Average across all instances</td></tr>
          <tr><td class="cs">Target Value</td><td class="co" style="font-weight:700">50%</td><td class="cs">Scale out above, scale in below</td></tr>
          <tr><td class="cs">Warmup Time</td><td class="cg" style="font-weight:700">300 sec</td><td class="cs">New instance stabilization time</td></tr>
          <tr><td class="cs">Health Check</td><td class="cg" style="font-weight:700">ELB</td><td class="cs">ALB /health endpoint check</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- AWS CLI Reference -->
  <div class="card">
    <div class="ch"><span class="ct">💻 Key AWS CLI Commands (Reference)</span></div>
    <div class="sl">Describe Auto Scaling Group</div>
    <div class="code">aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names WebApp-ASG</div>
    <div class="sl">Describe ALB</div>
    <div class="code">aws elbv2 describe-load-balancers --names WebApp-ALB</div>
    <div class="sl">View CloudWatch CPU Metric</div>
    <div class="code">aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUUtilization --period 60 --statistics Average --start-time 2026-04-08T00:00:00Z --end-time 2026-04-08T01:00:00Z</div>
    <div class="sl">Set Desired Capacity Manually</div>
    <div class="code">aws autoscaling set-desired-capacity --auto-scaling-group-name WebApp-ASG --desired-capacity 3</div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 7 — LOGS
// ═══════════════════════════════════════════════════════════
app.get('/logs', (req, res) => {
  res.send(html('Request Logs', 'logs', `
<div class="pg">
  <div class="ph" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
    <div><h1>📜 Request Logs</h1><p>Last ${reqLog.length} requests tracked in memory</p></div>
    <div style="display:flex;gap:10px">
      <span class="badge badge-green">Total: ${totalReqs}</span>
      <span class="badge badge-blue">Logged: ${reqLog.length}</span>
    </div>
  </div>

  <div class="g3" style="margin-bottom:18px">
    <div class="card"><div class="ch"><span class="ct">Total Requests</span><span class="ci">📡</span></div><div class="sv cb">${totalReqs}</div><div class="ss">All time since start</div></div>
    <div class="card"><div class="ch"><span class="ct">Uptime</span><span class="ci">⏱️</span></div><div class="sv cg">${fmt.uptime(process.uptime())}</div><div class="ss">Process running time</div></div>
    <div class="card"><div class="ch"><span class="ct">Start Time</span><span class="ci">🚀</span></div><div class="sv cp" style="font-size:1.1rem">${new Date(APP_START).toLocaleTimeString()}</div><div class="ss">${new Date(APP_START).toLocaleDateString()}</div></div>
  </div>

  <div class="card">
    <div class="ch"><span class="ct">🗂️ Recent Requests</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>#</th><th>Time</th><th>Method</th><th>Path</th><th>Client IP</th><th>User Agent</th></tr></thead>
        <tbody>
          ${reqLog.map(r => `
            <tr>
              <td class="cs">${r.no}</td>
              <td class="cs" style="white-space:nowrap">${r.time}</td>
              <td style="color:${r.method==='GET'?'#4ade80':'#fbbf24'};font-weight:700">${r.method}</td>
              <td class="cb">${r.path}</td>
              <td class="cs" style="font-size:.75rem">${r.ip}</td>
              <td class="cs" style="font-size:.72rem;max-width:200px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${r.ua}</td>
            </tr>`).join('')}
          ${reqLog.length===0 ? '<tr><td colspan="6" style="color:#1e293b;text-align:center;padding:20px;font-size:.85rem">No requests logged yet — navigate to other pages</td></tr>' : ''}
        </tbody>
      </table>
    </div>
  </div>

  <!-- Route Guide -->
  <div class="card" style="margin-top:18px">
    <div class="ch"><span class="ct">🗺️ All Available Routes</span></div>
    <div class="tw">
      <table>
        <thead><tr><th>Route</th><th>Purpose</th><th>Used By</th></tr></thead>
        <tbody>
          <tr><td class="cb" style="font-weight:700">/</td><td class="cs">Home page with project overview</td><td class="cs">Visitors</td></tr>
          <tr><td class="cb" style="font-weight:700">/dashboard</td><td class="cs">Live server metrics dashboard</td><td class="cs">Team / Demo</td></tr>
          <tr><td class="cb" style="font-weight:700">/health</td><td class="cs">JSON health status endpoint</td><td class="cr" style="font-weight:600">AWS ALB ← Critical</td></tr>
          <tr><td class="cb" style="font-weight:700">/team</td><td class="cs">Team members and task breakdown</td><td class="cs">Viva</td></tr>
          <tr><td class="cb" style="font-weight:700">/about</td><td class="cs">Project overview and steps</td><td class="cs">Viva</td></tr>
          <tr><td class="cb" style="font-weight:700">/aws</td><td class="cs">AWS architecture and components</td><td class="cs">Viva</td></tr>
          <tr><td class="cb" style="font-weight:700">/logs</td><td class="cs">Request logs and route guide</td><td class="cs">Monitoring</td></tr>
          <tr><td class="cb" style="font-weight:700">/viva</td><td class="cs">20 viva Q&amp;A + demo steps</td><td class="cs">Exam Prep</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  ROUTE 8 — VIVA PREP
// ═══════════════════════════════════════════════════════════
app.get('/viva', (req, res) => {
  const qna = [
    ['What is Auto Scaling?', 'Auto Scaling automatically adjusts the number of EC2 instances based on demand. When CPU exceeds 50%, new instances are launched. When load drops, instances are terminated. This ensures availability and cost efficiency.'],
    ['What is ALB?', 'Application Load Balancer (ALB) is a Layer 7 load balancer that distributes incoming HTTP/HTTPS traffic across multiple EC2 instances. It listens on port 80 and forwards to Target Group on port 3000.'],
    ['What is an AMI?', 'Amazon Machine Image is a template containing OS, app code, and configurations. We create it from our running EC2 instance after deploying the app. Auto Scaling uses it to launch identical new instances.'],
    ['What triggers scaling?', 'CloudWatch monitors Average CPU Utilization every 60 seconds. Our Target Tracking Policy targets 50%. When CPU stays above 50% for 3 consecutive data points (approx 3 mins), a scale-out event is triggered.'],
    ['What is a Launch Template?', 'A Launch Template defines the instance configuration: AMI ID, instance type (t2.micro), key pair, security group, and optional user data script. Auto Scaling Group uses it to launch new EC2 instances.'],
    ['What is a Target Group?', 'A Target Group is a set of EC2 instances that ALB routes traffic to. Ours uses port 3000 and performs health checks on /health endpoint every 30 seconds.'],
    ['What is PM2?', 'PM2 is a Node.js process manager that keeps the app running in the background 24/7. It restarts the app automatically if it crashes and survives EC2 reboots via pm2 startup + pm2 save.'],
    ['What is the /health endpoint?', 'A dedicated route returning JSON {status: "healthy", ...} with HTTP 200. ALB pings this every 30 seconds. If an instance fails health checks twice, ALB stops routing traffic to it and ASG replaces it.'],
    ['Min Desired Max values?', 'Min:1 ensures at least one instance is always running. Desired:2 is the normal operating state. Max:4 is the upper limit to control costs. AWS never creates more than Max instances.'],
    ['What is CloudWatch?', 'Amazon CloudWatch is a monitoring service that collects metrics like CPU utilization, network I/O, and disk reads from EC2. Our scaling policy uses the EC2 CPUUtilization metric to trigger scale-out/scale-in.'],
    ['How does scale-in work?', 'When CPU drops below the target (50%), CloudWatch detects it. After the cooldown period, ASG terminates the excess instance. It always terminates from the Availability Zone with the most instances.'],
    ['What ports did you open?', 'Port 22 (SSH) for terminal access, Port 80 (HTTP) for ALB web traffic, Port 3000 (Custom TCP) for the Node.js application. These are configured in the EC2 Security Group inbound rules.'],
    ['What is Target Tracking?', 'Target Tracking Scaling Policy tells AWS to keep a specific metric at a target value (50% CPU). AWS automatically creates and manages CloudWatch alarms and calculates how many instances to add or remove.'],
    ['How did you test scaling?', 'We SSHed into an EC2 instance and ran: stress --cpu 4 --timeout 300. This spikes CPU above 50% for 5 minutes, triggering CloudWatch alarm → ASG launches new instances → visible in EC2 dashboard.'],
    ['Why Node.js?', 'Node.js is lightweight and fast for I/O-bound tasks. It starts quickly which is ideal for auto scaling since new instances need to be ready fast. Express framework makes route creation simple.'],
    ['What is a Security Group?', 'A Security Group acts as a virtual firewall for EC2 instances. It controls inbound and outbound traffic. We opened ports 22, 80, and 3000 inbound. Security Groups are stateful — return traffic is automatically allowed.'],
    ['How does ALB health check work?', 'ALB sends HTTP GET to /health on port 3000 every 30 seconds. If the instance returns HTTP 200, it is Healthy. After 2 consecutive failures (60 seconds), instance is marked Unhealthy and removed from rotation.'],
    ['What is a VPC?', 'Virtual Private Cloud is a logically isolated network in AWS. Our EC2 instances, ALB, and ASG all run inside the default VPC. It provides network isolation and security between AWS resources.'],
    ['Difference ALB vs NLB?', 'ALB (Application Load Balancer) operates at Layer 7 (HTTP/HTTPS) and supports path-based routing and host-based routing. NLB (Network Load Balancer) operates at Layer 4 (TCP/UDP) and is used for ultra-low latency and static IPs.'],
    ['What is scale-out cooldown?', 'Cooldown period (default 300 seconds) prevents ASG from launching more instances immediately after a scale-out event. It waits for new instances to stabilize and metrics to settle before evaluating the policy again.'],
  ];

  res.send(html('Viva Prep', 'viva', `
<div class="pg">
  <div class="ph"><h1>🎤 Viva Preparation</h1><p>20 expected questions with detailed answers + demo steps + common mistakes</p></div>

  <!-- DEMO STEPS -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">🎬 Demo Flow (What to Show Professor)</span></div>
    ${[
      ['Open ALB DNS in browser','Show homepage with hostname. Refresh 5–6 times — hostname changes proving load balancing across 2 instances.'],
      ['Open /dashboard','Show live CPU, RAM, uptime metrics. Explain each metric while professor watches.'],
      ['Open EC2 Console','Show 2 running instances in Auto Scaling Group. Show Min:1 Des:2 Max:4 settings.'],
      ['Run stress command','SSH into instance. Run: stress --cpu 4 --timeout 300. Watch CPU spike in CloudWatch.'],
      ['Show CloudWatch graph','CPU crosses 50% → show alarm triggered → new instance launching (takes ~2 mins).'],
      ['Show instance count change','EC2 dashboard shows 3rd instance appearing. ASG Activity tab shows "Launching instance: i-0abc123".'],
      ['Stop stress, show scale-in','After 300 seconds, CPU drops. After cooldown, 3rd instance terminates. Count returns to 2.'],
      ['Show /health JSON','Open ALB-URL/health in browser. Show AWS ALB uses this to verify instances are alive.'],
    ].map(([t,d],i) => `
      <div class="vstep">
        <div class="vnum">${i+1}</div>
        <div class="vtxt"><strong>${t}</strong><br>${d}</div>
      </div>`).join('')}
  </div>

  <!-- Q&A -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">❓ 20 Viva Questions & Answers</span></div>
    ${qna.map(([q,a],i) => `
      <div class="qa-item">
        <div class="qa-q"><span class="badge badge-blue">${i+1}</span>${q}</div>
        <div class="qa-a">${a}</div>
      </div>`).join('')}
  </div>

  <!-- Common Mistakes -->
  <div class="card" style="margin-bottom:18px">
    <div class="ch"><span class="ct">⚠️ Common Mistakes to Avoid</span></div>
    ${[
      ['Not opening port 3000','ALB health check will fail and all instances will show Unhealthy. App traffic won\'t reach Node.js.','Fix: Add Custom TCP 3000 rule to Security Group'],
      ['Not running pm2 save','After AMI creation, new scaled instances won\'t start the app automatically on boot.','Fix: Run pm2 startup then pm2 save before creating AMI'],
      ['Wrong health check port','If Target Group health check port is 80 instead of 3000, all checks will fail.','Fix: Set health check port to 3000, path to /health'],
      ['Not attaching ALB to ASG','New instances from scaling won\'t receive any traffic without ALB attachment.','Fix: Attach Target Group to ASG during creation'],
      ['Creating AMI before pm2 save','New instances won\'t have app running — health checks fail immediately.','Fix: Always verify pm2 list shows app running before AMI'],
      ['Wrong AMI in Launch Template','ASG launches blank instances without Node.js app installed.','Fix: Always use AutoScaleApp-v1 AMI in Launch Template'],
      ['Security Group not attached to Launch Template','New instances launch without firewall rules, ports blocked.','Fix: Select correct Security Group in Launch Template'],
      ['Not choosing 2+ Availability Zones for ALB','ALB creation will fail — requires minimum 2 AZs.','Fix: Select at least 2 availability zones when creating ALB'],
    ].map(([e,d,f]) => `
      <div class="merr">
        <div class="mi">❌</div>
        <div>
          <div style="color:#f87171;font-weight:600;font-size:.85rem;margin-bottom:3px">${e}</div>
          <div style="color:#6b7280;font-size:.8rem;margin-bottom:3px">${d}</div>
          <div class="mf">✅ ${f}</div>
        </div>
      </div>`).join('')}
  </div>

  <!-- Quick Commands -->
  <div class="card">
    <div class="ch"><span class="ct">💻 Commands Cheat Sheet</span></div>
    <div class="sl">EC2 — Install and Start App</div>
    <div class="code">sudo yum update -y
curl -sL https://rpm.nodesource.com/setup_18.x | sudo bash -
sudo yum install -y nodejs git
sudo npm install -g pm2
git clone https://github.com/YOUR_USERNAME/autoscale-app
cd autoscale-app && npm install
pm2 start index.js --name "autoscale-app"
pm2 startup        # copy and run the output command
pm2 save</div>
    <div class="sl">Load Testing — Trigger Auto Scaling</div>
    <div class="code">sudo yum install stress -y
stress --cpu 4 --timeout 300</div>
    <div class="sl">Apache Bench — External Load Test</div>
    <div class="code">ab -n 10000 -c 200 http://YOUR-ALB-DNS/</div>
    <div class="sl">Check PM2 Status</div>
    <div class="code">pm2 list
pm2 logs autoscale-app
pm2 restart autoscale-app</div>
    <div class="sl">Test Health Endpoint</div>
    <div class="code">curl http://localhost:3000/health</div>
  </div>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  404 HANDLER
// ═══════════════════════════════════════════════════════════
app.use((req, res) => {
  totalErrors++;
  res.status(404).send(html('404', '', `
<div style="text-align:center;padding:100px 20px">
  <div style="font-size:4rem;margin-bottom:16px">🌌</div>
  <h1 style="font-size:2rem;color:#f1f5f9;margin-bottom:10px">404 — Page Not Found</h1>
  <p style="color:#374151;margin-bottom:28px">The route <code style="color:#38bdf8">${req.path}</code> does not exist.</p>
  <a href="/" class="btn btn-pr">🏠 Go Home</a>
  &nbsp;
  <a href="/dashboard" class="btn btn-se">📊 Dashboard</a>
</div>`));
});

// ═══════════════════════════════════════════════════════════
//  START SERVER
// ═══════════════════════════════════════════════════════════
app.listen(PORT, () => {
  console.log('');
  console.log('╔═══════════════════════════════════════════════╗');
  console.log('║       AWS Auto Scaling App — STARTED          ║');
  console.log('╠═══════════════════════════════════════════════╣');
  console.log(`║  🏠 Home       →  http://localhost:${PORT}/          ║`);
  console.log(`║  📊 Dashboard  →  http://localhost:${PORT}/dashboard  ║`);
  console.log(`║  ❤️  Health    →  http://localhost:${PORT}/health     ║`);
  console.log(`║  👥 Team       →  http://localhost:${PORT}/team       ║`);
  console.log(`║  📋 About      →  http://localhost:${PORT}/about      ║`);
  console.log(`║  ☁️  AWS        →  http://localhost:${PORT}/aws        ║`);
  console.log(`║  📜 Logs       →  http://localhost:${PORT}/logs       ║`);
  console.log(`║  🎤 Viva       →  http://localhost:${PORT}/viva       ║`);
  console.log('╠═══════════════════════════════════════════════╣');
  console.log('║  👤 Ankit Attri     — 23BCS13692              ║');
  console.log('║  👤 Harshit         — 23BCS11311              ║');
  console.log('║  👤 Prahlad         — 23BCS11472              ║');
  console.log('║  🏫 Chandigarh University — 23CSH-351         ║');
  console.log('╚═══════════════════════════════════════════════╝');
  console.log('');
});

process.on('SIGINT',  () => { console.log('\n🛑 Graceful shutdown...'); process.exit(0); });
process.on('SIGTERM', () => { console.log('\n🛑 Terminated.');        process.exit(0); });