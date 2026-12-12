export function initShell() {
  const sidebar = document.getElementById("sidebar");
  const button = document.getElementById("menu-btn");
  const backdrop = document.getElementById("backdrop");
  if (!sidebar || !button || !backdrop) return;

  function close() {
    sidebar.classList.remove("is-open");
    backdrop.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Open menu");
  }

  function open() {
    sidebar.classList.add("is-open");
    backdrop.hidden = false;
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-label", "Close menu");
  }

  button.addEventListener("click", () => {
    if (sidebar.classList.contains("is-open")) close();
    else open();
  });
  backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebar.classList.contains("is-open") && !document.querySelector(".modal-back")) close();
  });
  sidebar.querySelectorAll("a").forEach((link) => link.addEventListener("click", close));
}
