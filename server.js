
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const crypto = require("crypto");
const { Pool } = require("pg");
const PgSession = require("connect-pg-simple")(session);

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL não configurada.");
}

if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD) {
  throw new Error("Configure SESSION_SECRET e ADMIN_PASSWORD.");
}

if (process.env.SESSION_SECRET.length < 32) {
  throw new Error("SESSION_SECRET precisa ter pelo menos 32 caracteres.");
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

const isProduction =
  process.env.NODE_ENV === "production" ||
  process.env.RENDER === "true";

const sessionStore = new PgSession({
  pool,
  tableName: "user_sessions",
  createTableIfMissing: false,
  pruneSessionInterval: 900
});

app.set("trust proxy", 1);

app.disable("x-powered-by");

app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(express.json({
  limit: "30kb",
  strict: true
}));

app.use(session({
  name: "santa.sid",
  store: sessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction,
    maxAge: 2 * 60 * 60 * 1000,
    path: "/"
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
  res.setHeader("Cache-Control", "no-store");

  if (req.session && req.session.isAdmin === true) {
    return next();
  }

  return res.status(401).json({
    error: "Acesso não autorizado."
  });
}

function safeCompare(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));

  if (first.length !== second.length) {
    return false;
  }

  return crypto.timingSafeEqual(first, second);
}

function hashDevice(deviceId) {
  return crypto
    .createHash("sha256")
    .update(deviceId)
    .digest("hex");
}

function requireCsrf(req, res, next) {
  const expected = req.session?.csrfToken;
  const received = req.get("x-csrf-token");

  if (
    typeof expected !== "string" ||
    typeof received !== "string" ||
    !safeCompare(expected, received)
  ) {
    return res.status(403).json({
      error: "Verificação de segurança inválida. Atualize o painel."
    });
  }

  next();
}

// VERIFICAR SE O NAVEGADOR JÁ ENVIOU
app.get("/api/dispositivo/status", async (req, res) => {
  try {
    const deviceId = String(req.query.deviceId || "");

    if (!/^[a-f0-9]{64}$/i.test(deviceId)) {
      return res.status(400).json({
        error: "Identificador inválido."
      });
    }

    const result = await pool.query(
      `SELECT device_hash
       FROM dispositivo_bloqueios
       WHERE device_hash = $1`,
      [hashDevice(deviceId)]
    );

    res.json({
      jaEnviado: result.rowCount > 0
    });
  } catch (err) {
    console.error("Erro ao verificar dispositivo:", err.message);

    res.status(500).json({
      error: "Erro ao verificar dispositivo."
    });
  }
});

// STATUS PÚBLICO DO RECRUTAMENTO
app.get("/api/recrutamento/status", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    res.json({
      aberto: result.rows[0]?.aberto ?? true
    });
  } catch (err) {
    console.error("Erro ao consultar recrutamento:", err.message);

    res.status(500).json({
      error: "Não foi possível consultar o recrutamento."
    });
  }
});

// TOKEN CSRF DO PAINEL
app.get("/api/admin/csrf", adminOnly, (req, res) => {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }

  res.json({
    csrfToken: req.session.csrfToken
  });
});

// STATUS DO RECRUTAMENTO NO ADMIN
app.get("/api/admin/recrutamento", adminOnly, async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    res.json({
      aberto: result.rows[0]?.aberto ?? true
    });
  } catch (err) {
    console.error("Erro ao consultar configuração:", err.message);

    res.status(500).json({
      error: "Erro ao consultar configuração."
    });
  }
});

// ABRIR OU FECHAR RECRUTAMENTO
app.patch(
  "/api/admin/recrutamento",
  adminOnly,
  requireCsrf,
  async (req, res) => {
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
  }
);

// ENVIO DAS INSCRIÇÕES
app.post("/api/inscricoes", submitLimiter, async (req, res) => {
  let client;
  let transactionStarted = false;

  try {
    const deviceId = String(req.body?.deviceId || "");

    if (!/^[a-f0-9]{64}$/i.test(deviceId)) {
      return res.status(400).json({
        error: "Não foi possível identificar este navegador. Atualize a página."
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
      const value = String(req.body?.[key] || "").trim();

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

    if (
      !/^\d{1,2}$/.test(data.idade) ||
      Number(data.idade) < 13 ||
      Number(data.idade) > 99
    ) {
      return res.status(400).json({
        error: "Informe uma idade válida."
      });
    }

    client = await pool.connect();

    const status = await client.query(
      "SELECT aberto FROM configuracoes WHERE id = 1"
    );

    if (status.rows[0]?.aberto === false) {
      return res.status(403).json({
        error: "O recrutamento está fechado no momento."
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
      id: Date.now().toString(36) +
        crypto.randomBytes(5).toString("hex"),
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
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            embeds: [embed]
          }),
          signal: AbortSignal.timeout(8000)
        });

        if (!response.ok) {
          console.error(
            "Discord webhook respondeu:",
            response.status
          );
        }
      } catch (err) {
        console.error(
          "Falha ao enviar para o Discord:",
          err.message
        );
      }
    }

    res.json({
      ok: true,
      message: "Inscrição enviada com sucesso!"
    });

  } catch (err) {
    if (transactionStarted && client) {
      await client.query("ROLLBACK").catch(() => {});
    }

    console.error("Erro ao salvar inscrição:", err.message);

    res.status(500).json({
      error: "Não foi possível salvar sua inscrição."
    });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// LOGIN ADMINISTRATIVO
app.post("/api/admin/login", loginLimiter, (req, res) => {
  const password = req.body?.password;

  if (
    typeof password !== "string" ||
    !safeCompare(password, process.env.ADMIN_PASSWORD)
  ) {
    return res.status(401).json({
      error: "Senha incorreta."
    });
  }

  // REGENERA A SESSÃO PARA EVITAR FIXAÇÃO DE SESSÃO
  req.session.regenerate(err => {
    if (err) {
      console.error("Erro ao regenerar sessão:", err.message);

      return res.status(500).json({
        error: "Não foi possível iniciar a sessão."
      });
    }

    req.session.isAdmin = true;
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");

    req.session.save(saveError => {
      if (saveError) {
        console.error("Erro ao salvar sessão:", saveError.message);

        return res.status(500).json({
          error: "Não foi possível salvar a sessão."
        });
      }

      res.json({
        ok: true
      });
    });
  });
});

// LOGOUT ADMINISTRATIVO
app.post(
  "/api/admin/logout",
  adminOnly,
  requireCsrf,
  (req, res) => {
    req.session.destroy(err => {
      if (err) {
        console.error("Erro ao encerrar sessão:", err.message);

        return res.status(500).json({
          error: "Não foi possível encerrar a sessão."
        });
      }

      res.clearCookie("santa.sid", {
        httpOnly: true,
        sameSite: "strict",
        secure: isProduction,
        path: "/"
      });

      res.json({
        ok: true
      });
    });
  }
);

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

    res.status(500).json({
      error: "Erro ao carregar inscrições."
    });
  }
});

// ATUALIZAR STATUS DA INSCRIÇÃO
app.patch(
  "/api/admin/inscricoes/:id",
  adminOnly,
  requireCsrf,
  async (req, res) => {
    try {
      const allowed = [
        "Pendente",
        "Em análise",
        "Aprovada",
        "Reprovada"
      ];

      const status = String(req.body?.status || "");

      if (!allowed.includes(status)) {
        return res.status(400).json({
          error: "Status inválido."
        });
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

      res.json({
        ok: true
      });
    } catch (err) {
      console.error("Erro ao atualizar inscrição:", err.message);

      res.status(500).json({
        error: "Erro ao atualizar inscrição."
      });
    }
  }
);

// PAINEL ADMINISTRATIVO
app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// TRATAMENTO DE ERROS DO EXPRESS
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      error: "O conteúdo enviado é muito grande."
    });
  }

  if (err instanceof SyntaxError && err.status === 400) {
    return res.status(400).json({
      error: "Requisição inválida."
    });
  }

  console.error("Erro inesperado:", err.message);

  res.status(500).json({
    error: "Ocorreu um erro interno."
  });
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

  // TABELA PERMANENTE DAS SESSÕES ADMINISTRATIVAS
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      sid VARCHAR NOT NULL PRIMARY KEY,
      sess JSON NOT NULL,
      expire TIMESTAMP(6) NOT NULL
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS IDX_user_sessions_expire
    ON user_sessions (expire)
  `);

  app.listen(PORT, () => {
    console.log(`Santa RP Staff rodando na porta ${PORT}`);
  });
}

startServer().catch(err => {
  console.error(
    "Não foi possível iniciar o servidor:",
    err.message
  );

  process.exit(1);
});
