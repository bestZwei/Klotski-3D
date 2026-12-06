// 自绘下拉菜单组件：原生 <select> 的弹出列表由操作系统渲染，CSS 无法定制，
// 因此保留原生 select 作为数据与 change 事件源，另建 button + listbox 承担视觉交互。
// 由 src/legacy/game.js 拆分而来，导入即完成 DOM 事件绑定。

const STYLED_SELECTS = [
  { id: "level-select", face: "level-face", menu: "level-menu" },
  { id: "difficulty-select", face: "difficulty-face", menu: "difficulty-menu" }
];
let openStyledSelect = null;
export function closeStyledSelect() {
  if (!openStyledSelect) return;
  openStyledSelect.shell.classList.remove("open");
  openStyledSelect.face.setAttribute("aria-expanded", "false");
  openStyledSelect.menu.setAttribute("aria-hidden", "true");
  if (openStyledSelect.island) openStyledSelect.island.classList.remove("menu-open");
  openStyledSelect = null;
}

export function refreshStyledSelect(id) {
  const cfg = STYLED_SELECTS.find((c) => c.id === id);
  if (!cfg) return;
  const native = document.getElementById(id);
  const face = document.getElementById(cfg.face);
  const menu = document.getElementById(cfg.menu);
  if (!native || !face || !menu) return;

  const opts = native.options || [];
  menu.innerHTML = "";
  for (let i = 0; i < opts.length; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "select-option" + (i === native.selectedIndex ? " selected" : "");
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", i === native.selectedIndex ? "true" : "false");
    btn.textContent = opts[i].textContent;
    btn.addEventListener("click", () => {
      // 只有真的换了选项才派发 change。原生 select 点同一项本来就不触发 change，
      // 但这里无条件 dispatch，导致「再点一次当前难度」会静默重开一局、丢掉当前盘面。
      const changed = i !== native.selectedIndex;
      native.selectedIndex = i;
      if (changed) native.dispatchEvent(new Event("change", { bubbles: true }));
      closeStyledSelect();
      face.focus();
    });
    menu.appendChild(btn);
  }

  const cur = opts[native.selectedIndex];
  face.textContent = cur ? cur.textContent : "";
  face.title = face.textContent;
  const aria = native.getAttribute("aria-label");
  if (aria) face.setAttribute("aria-label", aria);
}

function openStyledMenu(cfg, shell, face, menu) {
  closeStyledSelect();
  refreshStyledSelect(cfg.id);
  shell.classList.add("open");
  face.setAttribute("aria-expanded", "true");
  menu.setAttribute("aria-hidden", "false");
  const island = shell.closest ? shell.closest(".hud-island") : shell.parentElement;
  if (island) island.classList.add("menu-open");
  openStyledSelect = { shell, face, menu, id: cfg.id, island };
  const items = menu.querySelectorAll(".select-option");
  const first = items.length ? items[0] : null;
  if (first && first.focus) first.focus();
}

function initStyledSelects() {
  STYLED_SELECTS.forEach((cfg) => {
    const native = document.getElementById(cfg.id);
    const face = document.getElementById(cfg.face);
    const menu = document.getElementById(cfg.menu);
    if (!native || !face || !menu) return;
    const shell = face.parentElement;
    native.tabIndex = -1;
    native.setAttribute("aria-hidden", "true");
    face.setAttribute("aria-haspopup", "listbox");
    face.setAttribute("aria-expanded", "false");

    face.addEventListener("click", (e) => {
      if (e && e.stopPropagation) e.stopPropagation();
      if (openStyledSelect && openStyledSelect.shell === shell) {
        closeStyledSelect();
        return;
      }
      openStyledMenu(cfg, shell, face, menu);
    });

    face.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        if (!openStyledSelect) openStyledMenu(cfg, shell, face, menu);
      } else if (e.key === "Escape") {
        if (e.stopPropagation) e.stopPropagation();
        closeStyledSelect();
      }
    });

    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        closeStyledSelect();
        face.focus();
        return;
      }
      const items = Array.prototype.slice.call(menu.querySelectorAll(".select-option"));
      const idx = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        const next =
          e.key === "ArrowDown" ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx < 0 ? 0 : idx - 1);
        if (items[next]) items[next].focus();
      } else if ((e.key === "Enter" || e.key === " ") && idx >= 0) {
        e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();
        items[idx].click();
      }
    });

    native.addEventListener("change", () => refreshStyledSelect(cfg.id));
    refreshStyledSelect(cfg.id);
  });

  document.addEventListener("pointerdown", (e) => {
    if (!openStyledSelect) return;
    const shell = openStyledSelect.shell;
    if (!shell.contains || !shell.contains(e.target)) closeStyledSelect();
  });
  window.addEventListener("resize", closeStyledSelect);
}
// 导入即初始化（与拆分前行为一致）：绑定 face/menu 事件与全局关闭监听
initStyledSelects();

export function isSelectOpen() {
  return openStyledSelect !== null;
}
