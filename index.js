// CBSE Result Monitor - Cloud Service
// Deploy on Render.com (free tier) or Railway
// Polls https://results.cbse.nic.in every 5 minutes
// Sends Gmail alert when page content changes

const https = require("https");
const http = require("http");
const crypto = require("crypto");
const nodemailer = require("nodemailer");

// ─── CONFIG ────────────────────────────────────────────────────────────────
const CONFIG = {
  CBSE_URL: "https://results.cbse.nic.in",
  POLL_INTERVAL_MS: 5 * 60 * 1000, // 5 minutes
  GMAIL_USER: process.env.GMAIL_USER,       // your Gmail address
  GMAIL_PASS: process.env.GMAIL_APP_PASS,   // Gmail App Password (not account password)
  NOTIFY_EMAIL: process.env.NOTIFY_EMAIL,   // email to notify (can be same)
  PORT: process.env.PORT || 3000,
};
// ───────────────────────────────────────────────────────────────────────────

let lastHash = null;
let lastChecked = null;
let changeCount = 0;

function fetchPage(url) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https") ? https : http;
    const req = client.get(url, { timeout: 15000 }, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve(data));
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Request timed out"));
    });
  });
}

function hashContent(html) {
  // Strip dynamic timestamps/counters, hash the structural content
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\d{2}:\d{2}:\d{2}/g, "") // remove time stamps
    .replace(/\s+/g, " ")
    .trim();
  return crypto.createHash("sha256").update(stripped).digest("hex");
}

async function sendAlert(oldHash, newHash) {
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: CONFIG.GMAIL_USER, pass: CONFIG.GMAIL_PASS },
  });

  const info = await transporter.sendMail({
    from: `"CBSE Monitor 🎓" <${CONFIG.GMAIL_USER}>`,
    to: CONFIG.NOTIFY_EMAIL,
    subject: "🚨 CBSE Results Page Has Changed!",
    html: `
      <div style="font-family: sans-serif; max-width: 600px;">
        <h2 style="color: #e53e3e;">CBSE Results Page Updated!</h2>
        <p>The CBSE results page has changed. Results may now be available.</p>
        <p>
          <a href="${CONFIG.CBSE_URL}" 
             style="background:#3182ce;color:white;padding:10px 20px;
                    text-decoration:none;border-radius:4px;display:inline-block">
            Open CBSE Results →
          </a>
        </p>
        <hr/>
        <p style="color:#666;font-size:12px;">
          Detected at: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}<br/>
          Change #${changeCount}<br/>
          Previous hash: ${oldHash?.slice(0, 12)}...<br/>
          New hash: ${newHash.slice(0, 12)}...
        </p>
        <p style="color:#666;font-size:12px;">
          Now open your browser extension on the lab PC to start fetching results.
        </p>
      </div>
    `,
  });

  console.log(`[ALERT] Email sent: ${info.messageId}`);
}

async function checkSite() {
  lastChecked = new Date();
  try {
    console.log(`[CHECK] ${lastChecked.toISOString()} - Fetching ${CONFIG.CBSE_URL}`);
    const html = await fetchPage(CONFIG.CBSE_URL);
    const hash = hashContent(html);

    if (lastHash === null) {
      lastHash = hash;
      console.log(`[INIT] Baseline hash stored: ${hash.slice(0, 12)}...`);
      return;
    }

    if (hash !== lastHash) {
      changeCount++;
      console.log(`[CHANGE] Page changed! Old: ${lastHash.slice(0, 12)} New: ${hash.slice(0, 12)}`);
      await sendAlert(lastHash, hash);
      lastHash = hash;
    } else {
      console.log(`[OK] No change. Hash: ${hash.slice(0, 12)}...`);
    }
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
  }
}

// ─── Keep-alive HTTP server (required by Render free tier) ─────────────────
const server = http.createServer((req, res) => {
  const status = {
    service: "CBSE Monitor",
    status: "running",
    lastChecked: lastChecked?.toISOString() || "not yet",
    lastHash: lastHash?.slice(0, 12) || "none",
    changeCount,
    nextCheck: lastChecked
      ? new Date(lastChecked.getTime() + CONFIG.POLL_INTERVAL_MS).toISOString()
      : "soon",
  };
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(status, null, 2));
});

server.listen(CONFIG.PORT, () => {
  console.log(`[SERVER] Status page at http://localhost:${CONFIG.PORT}`);
});

// ─── Start polling ─────────────────────────────────────────────────────────
console.log("[START] CBSE Monitor starting...");
checkSite(); // immediate first check
setInterval(checkSite, CONFIG.POLL_INTERVAL_MS);
