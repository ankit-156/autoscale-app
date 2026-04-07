const express = require('express');
const os = require('os');
const app = express();
const PORT = 3000;

// ── Main Route ─────────────────────────────────
app.get('/', (req, res) => {
  res.send(`
    <html>
      <head><title>Auto Scaling App</title></head>
      <body style="font-family:Arial; text-align:center; padding:50px;">
        <h1>🚀 Auto Scaling App is Running!</h1>
        <p><b>Server Hostname:</b> ${os.hostname()}</p>
        <p><b>Server Time:</b> ${new Date().toLocaleString()}</p>
        <p><b>Node Version:</b> ${process.version}</p>
      </body>
    </html>
  `);
});

// ── Health Check Route (Required by AWS ALB) ───
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'healthy',
    uptime: `${Math.floor(process.uptime())}s`,
    hostname: os.hostname(),
    timestamp: new Date().toISOString()
  });
});

// ── Start Server ───────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Server running at http://localhost:${PORT}`);
});

// ── Graceful Shutdown (Production Best Practice) 
process.on('SIGINT', () => {
  console.log('Server shutting down gracefully...');
  process.exit(0);
});