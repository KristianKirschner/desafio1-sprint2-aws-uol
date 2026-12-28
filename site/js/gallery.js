const principal = document.querySelector("#foto-principal");
const miniaturas = document.querySelectorAll(".gallery-thumb");

miniaturas.forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    principal.src = link.getAttribute("href");
    principal.alt = link.querySelector("img").alt;
    miniaturas.forEach((m) => m.classList.toggle("is-active", m === link));
  });
});
