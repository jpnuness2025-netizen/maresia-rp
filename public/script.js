
// ========================================
// MARESIA RP — SCRIPT PRINCIPAL
// ========================================

// Evita mostrar o site antes de verificar o bloqueio.
document.documentElement.style.visibility = "hidden";

function getDeviceId() {
  let deviceId = localStorage.getItem("maresia_device_id");

  if (!/^[a-f0-9]{64}$/i.test(deviceId || "")) {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);

    deviceId = Array.from(bytes)
      .map(byte => byte.toString(16).padStart(2, "0"))
      .join("");

    localStorage.setItem("maresia_device_id", deviceId);
  }

  return deviceId;
}

// Tela exibida quando já existe uma inscrição.
function showSubmittedScreen() {
  document.body.innerHTML = `
    <main style="
      min-height:100vh;
      display:flex;
      align-items:center;
      justify-content:center;
      padding:24px;
      background:#08090b;
      color:#fff;
      font-family:Arial,sans-serif;
      text-align:center;
    ">
      <section style="max-width:600px;">
        <div style="
          width:76px;
          height:76px;
          margin:0 auto 28px;
          border:2px solid #f5c400;
          border-radius:50%;
          display:flex;
          align-items:center;
          justify-content:center;
          color:#f5c400;
          font-size:36px;
        ">✓</div>

        <p style="
          color:#f5c400;
          font-size:12px;
          font-weight:800;
          letter-spacing:4px;
        ">MARESIA RP</p>

        <h1 style="
          font-size:clamp(30px,6vw,48px);
          font-weight:900;
          margin:15px 0;
        ">FORMULÁRIO JÁ ENVIADO</h1>

        <p style="
          color:#b8b8b8;
          font-size:16px;
          line-height:1.8;
        ">
          Você já enviou sua candidatura para a equipe Maresia RP.
          Aguarde a análise da liderança.
        </p>
      </section>
    </main>
  `;

  document.documentElement.style.visibility = "visible";
}

// Verifica o navegador antes de liberar o site.
async function checkDevice() {
  try {
    const deviceId = getDeviceId();

    const response = await fetch(
      "/api/dispositivo/status?deviceId=" +
      encodeURIComponent(deviceId),
      { cache: "no-store" }
    );

    if (!response.ok) return false;

    const result = await response.json();

    return result.jaEnviado === true;

  } catch (error) {
    console.error("Erro ao verificar dispositivo:", error);
    return false;
  }
}

// ========================================
// INICIALIZAÇÃO
// ========================================

async function initializeSite() {
  const alreadySubmitted = await checkDevice();

  if (alreadySubmitted) {
    showSubmittedScreen();
    return;
  }

  document.documentElement.style.visibility = "visible";

  const form = document.getElementById("applicationForm");
  const message = document.getElementById("formMessage");
  const menuToggle = document.getElementById("menuToggle");
  const nav = document.getElementById("nav");

  let pages = [];
  let resetSteps = null;

  // MENU
  if (menuToggle && nav) {
    menuToggle.addEventListener("click", () => {
      nav.classList.toggle("open");
    });

    nav.querySelectorAll("a").forEach(link => {
      link.addEventListener("click", () => nav.classList.remove("open"));
    });
  }

  // DISCORD
  fetch("/config.json")
    .then(response => response.ok ? response.json() : {})
    .then(config => {
      const discordLink = document.getElementById("discordLink");
      const supportLink = document.getElementById("supportLink");

      if (config.discordInvite) {
        if (discordLink) discordLink.href = config.discordInvite;
        if (supportLink) supportLink.href = config.discordInvite;
      }
    })
    .catch(() => {});

  // FUNDO ROTATIVO SOMENTE NA CAPA
  const hero = document.querySelector(".hero");
  const backgrounds = ["/bg1.jpg", "/bg2.jpg", "/bg3.jpg"];

  if (hero) {
    const firstLayer = document.createElement("div");
    const secondLayer = document.createElement("div");

    firstLayer.className = "hero-background active";
    secondLayer.className = "hero-background";

    hero.prepend(secondLayer);
    hero.prepend(firstLayer);

    backgrounds.forEach(src => {
      const img = new Image();
      img.src = src;
    });

    let bgIndex = 0;
    let activeLayer = firstLayer;
    let inactiveLayer = secondLayer;

    activeLayer.style.backgroundImage = `url("${backgrounds[0]}")`;

    setInterval(() => {
      bgIndex = (bgIndex + 1) % backgrounds.length;

      inactiveLayer.style.backgroundImage =
        `url("${backgrounds[bgIndex]}")`;

      inactiveLayer.classList.add("active");
      activeLayer.classList.remove("active");

      const previousLayer = activeLayer;
      activeLayer = inactiveLayer;
      inactiveLayer = previousLayer;
    }, 3000);
  }

  // FORMULÁRIO EM 4 ETAPAS
  if (form) {
    const original = [...form.children];
    const groups = [];
    let group = null;

    original.forEach(element => {
      if (element.classList.contains("form-intro")) {
        group = [element];
        groups.push(group);
      } else if (
        group &&
        element.classList.contains("form-grid")
      ) {
        group.push(element);
        group = null;
      }
    });

    const consent = form.querySelector(".consent");
    const submit = form.querySelector(".submit-btn");

    pages = groups.map(elements => {
      const page = document.createElement("section");
      page.className = "form-step";

      elements.forEach(element => page.appendChild(element));

      return page;
    });

    if (pages.length) {
      const lastPage = pages[pages.length - 1];

      if (consent) lastPage.appendChild(consent);
      if (submit) lastPage.appendChild(submit);

      pages.forEach(page => {
        form.insertBefore(page, message || null);
      });

      // PROGRESSO
      const progress = document.createElement("div");
      progress.className = "step-progress";

      progress.innerHTML = `
        <div class="step-progress-top">
          <span id="stepLabel"></span>
          <span id="stepPercent"></span>
        </div>
        <div class="step-track">
          <span id="stepBar"></span>
        </div>
        <div class="step-dots">
          ${pages.map((_, i) =>
            `<span class="step-dot">${i + 1}</span>`
          ).join("")}
        </div>
      `;

      // NAVEGAÇÃO
      const navigation = document.createElement("div");
      navigation.className = "step-navigation";

      navigation.innerHTML = `
        <button type="button" class="step-back" id="stepBack">
          ← VOLTAR
        </button>
        <button type="button" class="step-next" id="stepNext">
          PRÓXIMA ETAPA →
        </button>
      `;

      form.insertBefore(progress, pages[0]);
      form.insertBefore(navigation, message || null);

      const back = navigation.querySelector("#stepBack");
      const next = navigation.querySelector("#stepNext");
      const label = progress.querySelector("#stepLabel");
      const percent = progress.querySelector("#stepPercent");
      const bar = progress.querySelector("#stepBar");
      const dots = [...progress.querySelectorAll(".step-dot")];

      let current = 0;

      function showPage(index) {
        current = index;

        pages.forEach((page, i) => {
          page.hidden = i !== index;
        });

        const value = Math.round(
          ((index + 1) / pages.length) * 100
        );

        label.textContent = `ETAPA ${index + 1} DE ${pages.length}`;
        percent.textContent = `${value}%`;
        bar.style.width = `${value}%`;

        dots.forEach((dot, i) => {
          dot.classList.toggle("active", i <= index);
        });

        back.hidden = index === 0;
        next.hidden = index === pages.length - 1;
      }

      resetSteps = () => showPage(0);

      function validatePage() {
        const fields = pages[current].querySelectorAll(
          "input, textarea, select"
        );

        for (const field of fields) {
          if (!field.checkValidity()) {
            field.reportValidity();
            field.focus();
            return false;
          }
        }

        return true;
      }

      next.addEventListener("click", () => {
        if (!validatePage()) return;

        showPage(current + 1);

        pages[current].scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      });

      back.addEventListener("click", () => {
        showPage(current - 1);

        pages[current].scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      });

      showPage(0);
    }

    // ENVIO COM IDENTIFICADOR DO NAVEGADOR
    form.addEventListener("submit", async event => {
      event.preventDefault();

      if (!form.reportValidity()) return;

      if (message) {
        message.className = "form-message";
        message.textContent = "Enviando candidatura...";
      }

      const button = form.querySelector(".submit-btn");
      if (button) button.disabled = true;

      const data = Object.fromEntries(
        new FormData(form).entries()
      );

      data.deviceId = getDeviceId();

      try {
        const response = await fetch("/api/inscricoes", {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(data)
        });

        const result = await response.json();

        // Já existe uma inscrição para este navegador,
        // Roblox ou Discord.
        if (response.status === 409) {
          showSubmittedScreen();
          return;
        }

        if (!response.ok) {
          throw new Error(
            result.error || "Não foi possível enviar."
          );
        }

        // O servidor confirmou a inscrição.
        showSubmittedScreen();

      } catch (error) {
        if (message) {
          message.className = "form-message error";
          message.textContent =
            error.message || "Erro ao enviar.";
        }

        if (button) button.disabled = false;
      }
    });
  }
}

initializeSite();
