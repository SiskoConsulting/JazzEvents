import { h, api, brandBar } from "/common.js";

/** Shows a PIN screen unless a remembered PIN still works. Resolves with the PIN. */
export async function pinGate(role, mount) {
  const storeKey = "quizpin:" + role;
  const saved = localStorage.getItem(storeKey);
  if (saved && (await api("/api/pin", { method: "POST", body: { role, pin: saved } }).catch(() => ({}))).ok) return saved;
  localStorage.removeItem(storeKey);
  return new Promise((resolve) => {
    const input = h("input", { class: "input", inputmode: "numeric", autocomplete: "off", maxlength: 12, type: "password", placeholder: "••••••" });
    const msg = h("div", { class: "err" });
    const btn = h("button", { class: "btn primary", type: "submit", style: { width: "100%", marginTop: "14px" } }, "Unlock");
    mount.replaceChildren(
      h("div", { class: "gate" },
        h("form", { class: "card stack", onsubmit: async (e) => {
          e.preventDefault();
          btn.disabled = true;
          const r = await api("/api/pin", { method: "POST", body: { role, pin: input.value.trim() } }).catch(() => ({}));
          btn.disabled = false;
          if (r.ok) {
            localStorage.setItem(storeKey, input.value.trim());
            resolve(input.value.trim());
          } else {
            msg.textContent = "That PIN isn't right";
            input.select();
          }
        } },
          h("div", { style: { display: "grid", placeItems: "center", marginBottom: "10px" } }, brandBar(window.BOOT.brand)),
          h("div", { class: "label" }, role === "admin" ? "Admin" : "Host console"),
          h("h2", { style: { fontSize: "26px" } }, "Enter PIN"),
          input, btn, msg))
    );
    input.focus();
  });
}

export function forgetPin(role) {
  localStorage.removeItem("quizpin:" + role);
}
