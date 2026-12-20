export function isHelpHash(hash = "") {
  const value = String(hash ?? "");
  return value === "#help" || value.startsWith("#help-");
}

export function isHelpSectionHash(hash = "") {
  return String(hash ?? "").startsWith("#help-");
}

export function applyHelpView(doc, showHelp, options = {}) {
  const hash = options.hash || "";
  const calculatorView = doc.getElementById("calculator-view");
  const helpPanel = doc.getElementById("help-panel");
  const helpLink = doc.getElementById("helpLink");
  if (calculatorView) calculatorView.hidden = showHelp;
  if (helpPanel) helpPanel.hidden = !showHelp;
  if (helpLink) {
    helpLink.classList.toggle("on", showHelp);
    if (showHelp) helpLink.setAttribute("aria-current", "page");
    else helpLink.removeAttribute("aria-current");
  }
  if (doc.body && doc.body.classList) {
    if (showHelp) doc.body.classList.add("help-open");
    else doc.body.classList.remove("help-open");
  }

  const sectionTarget = showHelp && isHelpSectionHash(hash);
  if (options.scroll !== false) {
    if (sectionTarget) {
      const target = doc.getElementById(hash.slice(1));
      if (target && typeof target.scrollIntoView === "function") target.scrollIntoView();
    } else if (typeof options.scrollTo === "function") {
      options.scrollTo(0, 0);
    }
  }

  if (options.focus && !sectionTarget) {
    const heading = showHelp
      ? helpPanel && typeof helpPanel.querySelector === "function" && helpPanel.querySelector("h2")
      : typeof doc.querySelector === "function" && doc.querySelector("#inputs-panel h2");
    if (heading && typeof heading.focus === "function") heading.focus();
  }

  return showHelp ? "help" : "calculator";
}
