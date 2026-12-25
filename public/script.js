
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
    link.addEventListener("click", () => nav.classList.remove("open"));
  });
}

// DISCORD
fetch("/config.json")
  .then(r => r.ok ? r.json() : {})
  .then(cfg => {
    if (cfg.discordInvite) {
      document.getElementById("discordLink").href = cfg.discordInvite;
      document.getElementById("supportLink").href = cfg.discordInvite;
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
    `linear-gradient(90deg,rgba(0,0,0,.82),rgba(0,0,0,.25)),url("${backgrounds[bgIndex]}")`;

  bgIndex = (bgIndex + 1) % backgrounds.length;
}

changeBackground();
setInterval(changeBackground, 3000);

// FORMULÁRIO EM ETAPAS
if (form) {
  form.setAttribute("novalidate", "true");

  const original = [...form.children];
  const groups = [];
  let group = null;

  original.forEach(element => {
    if (element.classList.contains("form-intro")) {
      group = { elements: [] };
      groups.push(group);
      group.elements.push(element);
    } else if (group && element.classList.contains("form-grid")) {
      group.elements.push(element);
    }
  });

  const firstIntro = original.find(el =>
    el.classList.contains("form-intro")
  );

  const pages = groups.map((group, index) => {
    const page = document.createElement("section");
    page.className = "form-step";
    page.append(...group.elements);
    return page;
  });

  if (pages.length && firstIntro) {
    form.insertBefore(pages[0], firstIntro);

    pages.slice(1).forEach(page => form.insertBefore(page, firstIntro));

    // Compromisso e botão ficam na última etapa
    const consent = form.querySelector(".consent");
    const submit = form.querySelector(".submit-btn");

    if (consent) pages[pages.length - 1].appendChild(consent);
    if (submit) pages[pages.length - 1].appendChild(submit);

    // Remove elementos antigos que já foram transferidos
    original.forEach(element => {
      if (element.classList.contains("form-intro") ||
          element.classList.contains("form-grid")) {
        element.remove();
      }
    });

    let current = 0;

    const progress = document.createElement("div");
    progress.className = "step-progress";
    progress.innerHTML = `
      <div class="step-progress-top">
        <span id="stepLabel"></span>
        <span id="stepPercent"></span>
      </div>
      <div class="step-track"><span id="stepBar"></span></div>
      <div class="step-dots">
        ${pages.map(() => '<span class="step-dot"></span>').join("")}
      </div>
    `;

    const navigation = document.createElement("div");
    navigation.className = "step-navigation";
    navigation.innerHTML = `
      <button type="button" id="stepBack">← VOLTAR</button>
      <button type="button" id="stepNext">PRÓXIMA ETAPA →</button>
    `;

    form.insertBefore(progress, pages[0]);
    form.appendChild(navigation);

    const back = navigation.querySelector("#stepBack");
    const next = navigation.querySelector("#stepNext");
    const label = progress.querySelector("#stepLabel");
    const percent = progress.querySelector("#stepPercent");
    const bar = progress.querySelector("#stepBar");
    const dots = [...progress.querySelectorAll(".step-dot")];
    const submit = form.querySelector(".submit-btn");

    function showPage(index) {
      current = index;

      pages.forEach((page, i) => {
        page.hidden = i !== index;
      });

      const value = Math.round(((index + 1) / pages.length) * 100);

      label.textContent = `ETAPA ${index + 1} DE ${pages.length}`;
      percent.textContent = `${value}%`;
      bar.style.width = `${value}%`;

      dots.forEach((dot, i) => {
        dot.classList.toggle("active", i <= index);
      });

      back.hidden = index === 0;
      next.hidden = index === pages.length - 1;
      submit.hidden = index !== pages.length - 1;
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
      pages[current].scrollIntoView({ behavior: "smooth" });
    });

    back.addEventListener("click", () => {
      showPage(current - 1);
      pages[current].scrollIntoView({ behavior: "smooth" });
    });

    showPage(0);
  }

  // ENVIO
  form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!form.reportValidity()) return;

    message.className = "form-message";
    message.textContent = "Enviando candidatura...";

    const button = form.querySelector(".submit-btn");
    button.disabled = true;

    const data = Object.fromEntries(new FormData(form).entries());

    try {
      const response = await fetch("/api/inscricoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Não foi possível enviar.");
      }

      message.classList.add("success");
      message.textContent =
        result.message || "Candidatura enviada com sucesso!";

      form.reset();

    } catch (error) {
      message.classList.add("error");
      message.textContent =
        error.message || "Erro ao enviar. Tente novamente.";
    } finally {
      button.disabled = false;
    }
  });
}
