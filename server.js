const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "inscricoes.json");

if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD) {
  console.warn("Configure SESSION_SECRET e ADMIN_PASSWORD no ambiente antes de publicar.");
}
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, "[]", "utf8");

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "30kb" }));
app.use(session({
  secret: process.env.SESSION_SECRET || "desenvolvimento-apenas-altere",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: 2 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

const submitLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });

function readApplications() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); }
  catch { return []; }
}
function writeApplications(items) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(items, null, 2), "utf8");
}
function adminOnly(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: "Acesso não autorizado." });
}

app.post("/api/inscricoes", submitLimiter, async (req, res) => {
  const fields = ["nome","idade","roblox","discord","experiencia","disponibilidade","motivacao","regra_mg","regra_pg","regra_info","hipotetica_denuncia","hipotetica_ofensa","hipotetica_staff","hipotetica_provas","hipotetica_prioridade","hipotetica_erro","observacao"];
  const data = {};
  for (const key of fields) {
    const value = String(req.body[key] || "").trim();
    if (key !== "observacao" && (!value || value.length > 1600)) return res.status(400).json({ error: "Preencha todos os campos obrigatórios corretamente." });
    if (value.length > 1600) return res.status(400).json({ error: "Uma das respostas ultrapassou o limite permitido." });
    data[key] = value;
  }
    if (!/^\d{1,2}$/.test(data.idade) || Number(data.idade) < 13 || Number(data.idade) > 99) return res.status(400).json({ error: "Informe uma idade válida." });
  const application = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    ...data, status: "Pendente", createdAt: new Date().toISOString()
  };
  const all = readApplications();
  all.unshift(application);
  writeApplications(all);

  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (webhook) {
    const labels = {
      nome:"Nome", idade:"Idade", roblox:"Usuário Roblox", discord:"Discord", experiencia:"Experiência",
      disponibilidade:"Disponibilidade", motivacao:"Motivação", regra_mg:"Conhecimento: MG", regra_pg:"Conhecimento: PG",
      regra_info:"Informações dentro do RP", hipotetica_denuncia:"Hipótese: denúncia", hipotetica_ofensa:"Hipótese: ofensas",
      hipotetica_staff:"Hipótese: conduta Staff", hipotetica_provas:"Hipótese: provas", hipotetica_prioridade:"Hipótese: prioridades",
      hipotetica_erro:"Hipótese: erro", observacao:"Observações"
    };
    const fields = Object.entries(labels).filter(([key]) => data[key]).map(([key,name]) => ({name, value: data[key].slice(0, 1024)}));
    const embed = { title:"Nova inscrição — Recrutamento Staff", color:15158332, fields, timestamp:application.createdAt };
    try {
      const response = await fetch(webhook, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ embeds: [embed] })
      });
      if (!response.ok) console.error("Discord webhook respondeu:", response.status);
    } catch (err) { console.error("Falha ao enviar para o Discord:", err.message); }
  }
  res.json({ ok: true, message: "Inscrição enviada com sucesso!" });
});

app.post("/api/admin/login", loginLimiter, (req, res) => {
  const password = String(req.body.password || "");
  if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Senha incorreta." });
  }
  req.session.isAdmin = true;
  res.json({ ok: true });
});
app.post("/api/admin/logout", adminOnly, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
app.get("/api/admin/inscricoes", adminOnly, (req, res) => {
  res.json(readApplications());
});
app.patch("/api/admin/inscricoes/:id", adminOnly, (req, res) => {
  const allowed = ["Pendente", "Em análise", "Aprovada", "Reprovada"];
  const status = String(req.body.status || "");
  if (!allowed.includes(status)) return res.status(400).json({ error: "Status inválido." });
  const all = readApplications();
  const item = all.find(x => x.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Inscrição não encontrada." });
  item.status = status;
  writeApplications(all);
  res.json({ ok: true });
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "public", "admin.html")));
app.listen(PORT, () => console.log(`Maresia Staff rodando em http://localhost:${PORT}`));