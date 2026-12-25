
const form = document.getElementById("applicationForm");
const message = document.getElementById("formMessage");
const menuToggle = document.getElementById("menuToggle");
const nav = document.getElementById("nav");

// MENU
if (menuToggle && nav) {
  menuToggle.addEventListener("click", () => {
    nav.classList.toggle("open");
  });

  nav.querySelectorAll("a").forEach(link => {
    link.addEventListener("click", () => {
      nav.classList.remove("open");
    });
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

// FUNDOS ROTATIVOS
const hero = document.querySelector(".hero");
const backgrounds = ["/bg1.jpg", "/bg2.jpg", "/bg3.jpg"];
let bgIndex = 0;

backgrounds.forEach(src => {
  const img = new Image();
  img.src = src;
});

function changeBackground() {
  if (!hero) return;

  hero.style.backgroundImage =
    `linear-gradient(90deg, rgba(0,0,0,.82), rgba(0,0,0,.25)), url("${backgrounds[bgIndex]}")`;

  bgIndex = (bgIndex + 1) % backgrounds.length;
}

changeBackground();
setInterval(changeBackground, 3000);

// FORMULÁRIO EM ETAPAS
if (form) {
  const original = [...form.children];
  const groups = [];
  let currentGroup = null;

  original.forEach(element => {
    if (element.classList.contains("form-intro")) {
      currentGroup = { elements: [] };
      groups.push(currentGroup);
      currentGroup.elements.push(element);
    } else if (
      currentGroup &&
      element.classList.contains("form-grid")
    ) {
      currentGroup.elements.push(element);
    }
  });

  const consent = form.querySelector(".consent");
  const submit = form.querySelector(".submit-btn");

  const pages = groups.map(group => {
    const page = document.createElement("section");
    page.className = "form-step";

    group.elements.forEach(element => {
      page.appendChild(element);
    });

    return page;
  });

  // Remove estruturas antigas
  original.forEach(element => {
    if (
      element.classList.contains("form-intro") ||
      element.classList.contains("form-grid")
    ) {
      element.remove();
    }
  });

  if (pages.length > 0) {
    // Coloca compromisso e envio na última etapa
    const lastPage = pages[pages.length - 1];

    if (consent) lastPage.appendChild(consent);
    if (submit) lastPage.appendChild(submit);

    // Insere as etapas antes da mensagem de envio
    pages.forEach(page => {
      form.insertBefore(page, message || null);
    });

    // BARRA DE PROGRESSO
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
        ${pages.map(() => '<span class="step-dot"></span>').join("")}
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

    const back = document.getElementById("stepBack");
    const next = document.getElementById("stepNext");

    const label = document.getElementById("stepLabel");
    const percent = document.getElementById("stepPercent");
    const bar = document.getElementById("stepBar");

    const dots = [...progress.querySelectorAll(".step-dot")];

    let current = 0;

    function showPage(index) {
      current = index;

      pages.forEach((page, i) => {
        page.hidden = i !== index;
        page.style.display = i === index ? "" : "none";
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

      if (submit) {
        submit.hidden = index !== pages.length - 1;
        submit.style.display =
          index === pages.length - 1 ? "" : "none";
      }
    }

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

  // ENVIO DA CANDIDATURA
  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (pages.length > 0) {
      const fields = pages[current].querySelectorAll(
        "input, textarea, select"
      );

      for (const field of fields) {
        if (!field.checkValidity()) {
          field.reportValidity();
          field.focus();
          return;
        }
      }
    }

    if (message) {
      message.className = "form-message";
      message.textContent = "Enviando candidatura...";
    }

    const button = form.querySelector(".submit-btn");

    if (button) button.disabled = true;

    const data = Object.fromEntries(
      new FormData(form).entries()
    );

    try {
      const response = await fetch("/api/inscricoes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(data)
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Não foi possível enviar."
        );
      }

      if (message) {
        message.classList.add("success");
        message.textContent =
          result.message || "Candidatura enviada com sucesso!";
      }

      form.reset();

      if (pages.length > 0) {
        showPage(0);
      }

    } catch (error) {
      if (message) {
        message.classList.add("error");
        message.textContent =
          error.message || "Erro ao enviar. Tente novamente.";
      }
    } finally {
      if (button) button.disabled = false;
    }
  });
}
