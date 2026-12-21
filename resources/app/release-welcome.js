(() => {
  "use strict";
  const dialog = document.querySelector("[data-release-welcome]");
  const trigger = document.querySelector("[data-release-open]");
  if (!dialog || !trigger) return;

  const seenKey = "wandou-release-welcome-seen";
  const version = dialog.dataset.version;
  let previousFocus;
  const show = () => {
    if (dialog.open) return;
    previousFocus = document.activeElement;
    dialog.showModal();
  };

  trigger.addEventListener("click", show);
  dialog.querySelector("[data-release-membership]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    try { localStorage.setItem(seenKey, version); } catch {}
    if (previousFocus?.isConnected) previousFocus.focus();
  });

  if (typeof window.wandouDesktopTabs?.open !== "function") return;
  try {
    if (localStorage.getItem(seenKey) === version) return;
  } catch {}
  show();
})();
