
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

    // Move os elementos para a etapa sem apagá-los.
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

  // ENVIO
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

      if (resetSteps) resetSteps();

    } catch (error) {
      if (message) {
        message.classList.add("error");
        message.textContent =
          error.message || "Erro ao enviar.";
      }
    } finally {
      if (button) button.disabled = false;
    }
  });
}
