/**
 * Setup guide page (built from docs/SETUP.<lang>.md): fills in this installation's extension ID
 * and adds copy buttons to code blocks.
 */
const id = chrome.runtime.id;

for (const el of Array.from(document.querySelectorAll("code"))) {
  if (el.closest("blockquote")) continue; // the note that explains the placeholder
  if (el.textContent?.includes("<extension-id>")) el.textContent = el.textContent.replaceAll("<extension-id>", id);
}

for (const pre of Array.from(document.querySelectorAll("pre"))) {
  const btn = document.createElement("button");
  btn.className = "small";
  btn.textContent = chrome.i18n.getMessage("copy");
  btn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(pre.querySelector("code")?.textContent ?? pre.textContent ?? "");
    btn.textContent = chrome.i18n.getMessage("copied");
    setTimeout(() => (btn.textContent = chrome.i18n.getMessage("copy")), 1500);
  });
  pre.appendChild(btn);
}

document.title = chrome.i18n.getMessage("setupGuide") + " – spoti-pl";
