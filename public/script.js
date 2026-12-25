const form=document.getElementById("applicationForm");
const message=document.getElementById("formMessage");
const menuToggle=document.getElementById("menuToggle"),nav=document.getElementById("nav");
menuToggle.addEventListener("click",()=>nav.classList.toggle("open"));
nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>nav.classList.remove("open")));
fetch("/config.json").then(r=>r.ok?r.json():{}).then(cfg=>{if(cfg.discordInvite){document.getElementById("discordLink").href=cfg.discordInvite;document.getElementById("supportLink").href=cfg.discordInvite;}}).catch(()=>{});
form.addEventListener("submit",async e=>{
 e.preventDefault();message.className="form-message";message.textContent="Enviando candidatura...";
 const data=Object.fromEntries(new FormData(form).entries());
 try{const r=await fetch("/api/inscricoes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 const result=await r.json();if(!r.ok)throw new Error(result.error||"Não foi possível enviar.");
 message.classList.add("success");message.textContent=result.message;form.reset();
 }catch(err){message.classList.add("error");message.textContent=err.message||"Erro ao enviar. Tente novamente.";}
});
