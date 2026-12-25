
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL não configurada.");
}

if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD) {
  throw new Error("Configure SESSION_SECRET e ADMIN_PASSWORD.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on("error", err => {
  console.error("Erro inesperado no banco:", err.message);
});

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "30kb" }));

app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 2 * 60 * 60 * 1000
  }
}));

app.use(express.static(path.join(__dirname, "public")));

const submitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false
});

function adminOnly(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ error: "Acesso não autorizado." });
}

function hashDevice(deviceId) {
  return crypto.createHash("sha256").update(deviceId).digest("hex");
}

// VERIFICAR SE O NAVEGADOR JÁ ENVIOU
app.get("/api/dispositivo/status", async (req, res) => {
  try {
    const deviceId = String(req.query.deviceId || "");

    if (!/^[a-f0-9]{64}$/i.test(deviceId)) {
      return res.status(400).json({ error: "Identificador inválido." });
    }

    const result = await pool.query(
      `SELECT device_hash
       FROM dispositivo_bloqueios
       WHERE device_hash = $1`,
      [hashDevice(deviceId)]
    );

    res.json({ jaEnviado: result.rowCount > 0 });
  } catch (err) {
    console.error("Erro ao verificar dispositivo:", err.message);
    res.status(500).json({ error: "Erro ao verificar dispositivo." });
  }
});

// STATUS PÚBLICO DO RECRUTAMENTO
app.get("/api/recrutamento/status", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    res.json({ aberto: result.rows[0]?.aberto ?? true });
  } catch (err) {
    console.error("Erro ao consultar recrutamento:", err.message);
    res.status(500).json({
      error: "Não foi possível consultar o recrutamento."
    });
  }
});

// STATUS DO RECRUTAMENTO NO ADMIN
app.get("/api/admin/recrutamento", adminOnly, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    res.json({ aberto: result.rows[0]?.aberto ?? true });
  } catch (err) {
    console.error("Erro ao consultar configuração:", err.message);
    res.status(500).json({ error: "Erro ao consultar configuração." });
  }
});

// ABRIR OU FECHAR RECRUTAMENTO
app.patch("/api/admin/recrutamento", adminOnly, async (req, res) => {
  try {
    if (typeof req.body.aberto !== "boolean") {
      return res.status(400).json({
        error: "Informe se o recrutamento ficará aberto ou fechado."
      });
    }

    await pool.query(
      `INSERT INTO configuracoes (id, aberto)
       VALUES (1, $1)
       ON CONFLICT (id)
       DO UPDATE SET aberto = EXCLUDED.aberto`,
      [req.body.aberto]
    );

    res.json({
      ok: true,
      aberto: req.body.aberto,
      message: req.body.aberto
        ? "Recrutamento aberto com sucesso!"
        : "Recrutamento fechado com sucesso!"
    });
  } catch (err) {
    console.error("Erro ao alterar recrutamento:", err.message);
    res.status(500).json({
      error: "Não foi possível alterar o recrutamento."
    });
  }
});

// ENVIO DAS INSCRIÇÕES
app.post("/api/inscricoes", submitLimiter, async (req, res) => {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    const deviceId = String(req.body.deviceId || "");

    if (!/^[a-f0-9]{64}$/i.test(deviceId)) {
      return res.status(400).json({
        error: "Não foi possível identificar este navegador. Atualize a página."
      });
    }

    const status = await client.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    if (status.rows[0]?.aberto === false) {
      return res.status(403).json({
        error: "O recrutamento está fechado no momento."
      });
    }

    const fields = [
      "nome", "idade", "roblox", "discord", "experiencia",
      "disponibilidade", "motivacao", "regra_mg", "regra_pg",
      "regra_info", "hipotetica_denuncia", "hipotetica_ofensa",
      "hipotetica_staff", "hipotetica_provas",
      "hipotetica_prioridade", "hipotetica_erro", "observacao"
    ];

    const data = {};

    for (const key of fields) {
      const value = String(req.body[key] || "").trim();

      if (key !== "observacao" && (!value || value.length > 1600)) {
        return res.status(400).json({
          error: "Preencha todos os campos obrigatórios corretamente."
        });
      }

      if (value.length > 1600) {
        return res.status(400).json({
          error: "Uma das respostas ultrapassou o limite permitido."
        });
      }

      data[key] = value;
    }

    if (!/^\d{1,2}$/.test(data.idade) ||
        Number(data.idade) < 13 ||
        Number(data.idade) > 99) {
      return res.status(400).json({
        error: "Informe uma idade válida."
      });
    }

    await client.query("BEGIN");
    transactionStarted = true;

    // EVITA ENVIOS SIMULTÂNEOS DUPLICADOS
    await client.query(
      "SELECT pg_advisory_xact_lock($1)",
      [724193]
    );

    // VERIFICA SE ROBLOX OU DISCORD JÁ FORAM UTILIZADOS
    const duplicada = await client.query(
      `SELECT id
       FROM inscricoes
       WHERE LOWER(TRIM(dados->>'roblox')) = LOWER(TRIM($1))
          OR LOWER(TRIM(dados->>'discord')) = LOWER(TRIM($2))
       LIMIT 1`,
      [data.roblox, data.discord]
    );

    if (duplicada.rowCount > 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        error: "FORMULÁRIO JÁ ENVIADO."
      });
    }

    const deviceHash = hashDevice(deviceId);

    // REGISTRA O NAVEGADOR UMA ÚNICA VEZ
    const deviceResult = await client.query(
      `INSERT INTO dispositivo_bloqueios (device_hash)
       VALUES ($1)
       ON CONFLICT (device_hash) DO NOTHING
       RETURNING device_hash`,
      [deviceHash]
    );

    if (deviceResult.rowCount === 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;

      return res.status(409).json({
        error: "FORMULÁRIO JÁ ENVIADO."
      });
    }

    const application = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      ...data,
      status: "Pendente",
      createdAt: new Date().toISOString()
    };

    await client.query(
      `INSERT INTO inscricoes (id, dados, status, created_at)
       VALUES ($1, $2, $3, $4)`,
      [
        application.id,
        JSON.stringify(data),
        application.status,
        application.createdAt
      ]
    );

    await client.query("COMMIT");
    transactionStarted = false;

    // ENVIO PARA O DISCORD
    const webhook = process.env.DISCORD_WEBHOOK_URL;

    if (webhook) {
      const labels = {
        nome: "Nome",
        idade: "Idade",
        roblox: "Usuário Roblox",
        discord: "Discord",
        experiencia: "Experiência",
        disponibilidade: "Disponibilidade",
        motivacao: "Motivação",
        regra_mg: "Conhecimento: MG",
        regra_pg: "Conhecimento: PG",
        regra_info: "Informações dentro do RP",
        hipotetica_denuncia: "Hipótese: denúncia",
        hipotetica_ofensa: "Hipótese: ofensas",
        hipotetica_staff: "Hipótese: conduta Staff",
        hipotetica_provas: "Hipótese: provas",
        hipotetica_prioridade: "Hipótese: prioridades",
        hipotetica_erro: "Hipótese: erro",
        observacao: "Observações"
      };

      const discordFields = Object.entries(labels)
        .filter(([key]) => data[key])
        .map(([key, name]) => ({
          name,
          value: data[key].slice(0, 1024)
        }));

      const embed = {
        title: "Nova inscrição — Recrutamento Staff",
        color: 15158332,
        fields: discordFields,
        timestamp: application.createdAt
      };

      try {
        const response = await fetch(webhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ embeds: [embed] })
        });

        if (!response.ok) {
          console.error("Discord webhook respondeu:", response.status);
        }
      } catch (err) {
        console.error("Falha ao enviar para o Discord:", err.message);
      }
    }

    res.json({
      ok: true,
      message: "Inscrição enviada com sucesso!"
    });

  } catch (err) {
    if (transactionStarted) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("Erro ao salvar inscrição:", err.message);

    res.status(500).json({
      error: "Não foi possível salvar sua inscrição."
    });
  } finally {
    client.release();
  }
});

// LOGIN ADMINISTRATIVO
app.post("/api/admin/login", loginLimiter, (req, res) => {
  const password = String(req.body.password || "");

  if (password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Senha incorreta." });
  }

  req.session.isAdmin = true;
  res.json({ ok: true });
});

// LOGOUT ADMINISTRATIVO
app.post("/api/admin/logout", adminOnly, (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

// LISTAR INSCRIÇÕES
app.get("/api/admin/inscricoes", adminOnly, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, dados, status, created_at
       FROM inscricoes
       ORDER BY created_at DESC`
    );

    const applications = result.rows.map(row => ({
      ...row.dados,
      id: row.id,
      status: row.status,
      createdAt: row.created_at
    }));

    res.json(applications);
  } catch (err) {
    console.error("Erro ao buscar inscrições:", err.message);
    res.status(500).json({ error: "Erro ao carregar inscrições." });
  }
});

// ATUALIZAR STATUS DA INSCRIÇÃO
app.patch("/api/admin/inscricoes/:id", adminOnly, async (req, res) => {
  try {
    const allowed = [
      "Pendente",
      "Em análise",
      "Aprovada",
      "Reprovada"
    ];

    const status = String(req.body.status || "");

    if (!allowed.includes(status)) {
      return res.status(400).json({ error: "Status inválido." });
    }

    const result = await pool.query(
      `UPDATE inscricoes
       SET status = $1
       WHERE id = $2
       RETURNING id`,
      [status, req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: "Inscrição não encontrada."
      });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao atualizar inscrição:", err.message);
    res.status(500).json({ error: "Erro ao atualizar inscrição." });
  }
});

// PAINEL ADMINISTRATIVO
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// INICIALIZAÇÃO
async function startServer() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS inscricoes (
      id TEXT PRIMARY KEY,
      dados JSONB NOT NULL,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS configuracoes (
      id INTEGER PRIMARY KEY,
      aberto BOOLEAN NOT NULL DEFAULT TRUE
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS dispositivo_bloqueios (
      device_hash TEXT PRIMARY KEY,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    INSERT INTO configuracoes (id, aberto)
    VALUES (1, TRUE)
    ON CONFLICT (id) DO NOTHING
  `);

  app.listen(PORT, () => {
    console.log(`Maresia Staff rodando na porta ${PORT}`);
  });
}

startServer().catch(err => {
  console.error("Não foi possível iniciar o servidor:", err.message);
  process.exit(1);
});
