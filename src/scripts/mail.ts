// Small enhancements for the mail client. Every page works without them.

const MAX_UPLOAD = 4 * 1024 * 1024;

const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${Math.floor((bytes / (1024 * 1024)) * 10) / 10} MB`;
};

const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Drafts are a convenience; without storage they just are not kept.
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      // As above.
    }
  },
};

/* The letter frame grows to its content, and wide newsletters are scaled to fit a phone. */
function fitLetter(frame: HTMLIFrameElement) {
  const fit = () => {
    const doc = frame.contentDocument;
    if (!doc?.documentElement || !doc.body) return;
    const root = doc.documentElement;
    // Measure unscaled, then scale: the body's bottom edge, not scrollHeight, so the frame can also shrink.
    root.style.zoom = "";
    const available = frame.clientWidth;
    const needed = root.scrollWidth;
    const height = doc.body.getBoundingClientRect().bottom + parseFloat(getComputedStyle(doc.body).marginBottom || "0");
    const scale = needed > available + 1 ? Math.max(0.45, available / needed) : 1;
    if (scale < 1) root.style.zoom = String(scale);
    frame.style.height = `${Math.max(48, Math.ceil(height * scale))}px`;
  };
  const start = () => {
    fit();
    const doc = frame.contentDocument;
    if (!doc?.body) return;
    let pending = 0;
    const schedule = () => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(fit);
    };
    new ResizeObserver(schedule).observe(doc.body);
    doc.querySelectorAll("img").forEach((image) => image.addEventListener("load", schedule, { once: true }));
    window.addEventListener("resize", schedule, { passive: true });
  };
  if (frame.contentDocument?.readyState === "complete") start();
  frame.addEventListener("load", start);
}

document.querySelectorAll<HTMLIFrameElement>("[data-letter]").forEach(fitLetter);

/* The list: filter what is on the page, and fetch new mail without a reload. */
const pane = document.querySelector<HTMLElement>("[data-list-pane]");

function applyFilter() {
  if (!pane) return;
  const input = pane.querySelector<HTMLInputElement>("[data-filter]");
  const term = input?.value.trim().toLowerCase() ?? "";
  let shown = 0;
  pane.querySelectorAll<HTMLElement>("[data-group]").forEach((group) => {
    let any = false;
    group.querySelectorAll<HTMLElement>("[data-row]").forEach((row) => {
      const match = !term || (row.dataset.text ?? "").includes(term);
      row.hidden = !match;
      if (match) any = true;
      if (match) shown += 1;
    });
    group.hidden = !any;
  });
  const empty = pane.querySelector<HTMLElement>("[data-filter-empty]");
  if (empty) empty.hidden = !term || shown > 0;
}

if (pane) {
  pane.addEventListener("input", (event) => {
    if ((event.target as HTMLElement).matches("[data-filter]")) applyFilter();
  });

  // A reply jumps to the box under the message and puts the cursor in it.
  document.querySelector<HTMLAnchorElement>("[data-reply-jump][href^='#']")?.addEventListener("click", () => {
    window.setTimeout(() => (document.querySelector<HTMLElement>("#quick-body-rich:not([hidden])") ?? document.querySelector<HTMLElement>("#quick-body"))?.focus(), 0);
  });

  if (pane.hasAttribute("data-live")) {
    const listUrl = () => {
      const url = new URL("/mail/inbox", location.origin);
      const cat = new URL(location.href).searchParams.get("cat");
      if (cat) url.searchParams.set("cat", cat);
      return url;
    };
    const selected = () => pane.querySelector<HTMLElement>(".mail-row.is-current")?.dataset.id ?? null;
    let last = Date.now();
    let busy = false;

    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const response = await fetch(listUrl(), { headers: { Accept: "text/html" }, credentials: "same-origin" });
        if (!response.ok || response.redirected) return;
        const next = new DOMParser().parseFromString(await response.text(), "text/html");
        const body = next.querySelector("[data-list-body]");
        const current = pane.querySelector("[data-list-body]");
        if (!body || !current) return;
        const ids = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>(".mail-row")).map((row) => row.dataset.id).join();
        if (ids(body) !== ids(current)) {
          const keep = selected();
          const query = location.search;
          body.querySelectorAll<HTMLAnchorElement>(".mail-row").forEach((row) => {
            const isCurrent = row.dataset.id === keep;
            row.classList.toggle("is-current", isCurrent);
            if (isCurrent) {
              row.setAttribute("aria-current", "true");
              row.classList.remove("is-unread");
            }
            if (query && !row.search) row.search = query;
          });
          current.replaceWith(document.importNode(body, true));
          applyFilter();
        }
        // Counts follow the list: the tabs, the rail and the title.
        const tabs = next.querySelector(".mail-tabs");
        const ownTabs = pane.querySelector(".mail-tabs");
        if (tabs && ownTabs) ownTabs.replaceWith(document.importNode(tabs, true));
        const folders = next.querySelector(".mail-folders");
        const ownFolders = document.querySelector(".mail-folders");
        if (folders && ownFolders && !selected()) ownFolders.replaceWith(document.importNode(folders, true));
        const readout = next.querySelector("[data-list-readout]");
        const ownReadout = pane.querySelector("[data-list-readout]");
        if (readout && ownReadout) ownReadout.textContent = readout.textContent;
        if (!selected() && next.title) document.title = next.title;
        last = Date.now();
      } catch {
        // Offline or mid-deploy: the next tick tries again.
      } finally {
        busy = false;
      }
    };

    window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - last > 30_000) void refresh();
    });
    pane.querySelector<HTMLAnchorElement>("[data-refresh]")?.addEventListener("click", (event) => {
      event.preventDefault();
      void refresh();
    });
  }
}

/* The rich editor: a contenteditable surface that writes the same simple tags Gmail does (b, i, u, lists, blockquote, a). */
const EDITOR_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "A", "UL", "OL", "LI", "BLOCKQUOTE", "P", "DIV", "BR", "SPAN", "H1", "H2", "H3", "PRE", "CODE"]);
const DROPPED_TAGS = new Set(["SCRIPT", "STYLE", "META", "LINK", "TITLE", "HEAD", "IFRAME", "OBJECT", "EMBED", "SVG", "IMG", "PICTURE", "VIDEO", "AUDIO", "FORM", "INPUT", "BUTTON", "SELECT", "TEXTAREA", "TEMPLATE", "NOSCRIPT"]);

/** Pasted and restored markup is reduced to what the toolbar itself can produce. */
function cleanHtml(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const walk = (parent: ParentNode) => {
    Array.from(parent.childNodes).forEach((node) => {
      if (node.nodeType === Node.COMMENT_NODE) return node.remove();
      if (!(node instanceof Element)) return;
      if (DROPPED_TAGS.has(node.tagName)) return node.remove();
      walk(node);
      if (!EDITOR_TAGS.has(node.tagName)) return node.replaceWith(...Array.from(node.childNodes));
      const href = node.tagName === "A" ? node.getAttribute("href") ?? "" : "";
      Array.from(node.attributes).forEach((attribute) => node.removeAttribute(attribute.name));
      if (/^(https?:\/\/|mailto:)/i.test(href)) node.setAttribute("href", href);
    });
  };
  walk(template.content);
  return template.innerHTML;
}

// execCommand is deprecated but still the one editing API every browser ships; it lives behind this one call.
const exec = (command: string, value?: string) => {
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
};

const textToHtml = (text: string) =>
  text
    .split("\n")
    .map((line) => `<div>${line ? line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : "<br>"}</div>`)
    .join("");

function initEditor(form: HTMLFormElement) {
  const root = form.querySelector<HTMLElement>("[data-editor]");
  const rich = root?.querySelector<HTMLElement>("[data-rich]");
  const area = root?.querySelector<HTMLTextAreaElement>("[data-body]");
  const htmlField = root?.querySelector<HTMLInputElement>("[data-body-html]");
  const toolbar = root?.querySelector<HTMLElement>("[data-editor-toolbar]");
  const linkBar = root?.querySelector<HTMLElement>("[data-editor-link]");
  const linkUrl = root?.querySelector<HTMLInputElement>("[data-link-url]");
  if (!root || !rich || !area || !htmlField || !toolbar) return null;

  // A restored draft wins over what the server rendered.
  if (htmlField.value) rich.innerHTML = cleanHtml(htmlField.value);
  else if (area.value !== area.defaultValue) rich.innerHTML = textToHtml(area.value);

  const required = area.required;
  area.required = false;
  area.hidden = true;
  rich.hidden = false;
  toolbar.hidden = false;
  exec("defaultParagraphSeparator", "div");
  exec("styleWithCSS", "false");

  const isEmpty = () => !rich.innerText.trim() && !rich.querySelector("li, blockquote");
  const sync = () => {
    const empty = isEmpty();
    rich.classList.toggle("is-empty", empty);
    area.value = empty ? "" : rich.innerText.replace(/ /g, " ").replace(/\n{3,}/g, "\n\n").trimEnd();
    htmlField.value = empty ? "" : rich.innerHTML;
  };

  const inside = (node: Node | null) => Boolean(node && rich.contains(node));
  const blockquoteAt = () => {
    const node = document.getSelection()?.anchorNode ?? null;
    const element = node instanceof Element ? node : node?.parentElement;
    return inside(node) ? element?.closest("blockquote") ?? null : null;
  };
  const linkAt = () => {
    const node = document.getSelection()?.anchorNode ?? null;
    const element = node instanceof Element ? node : node?.parentElement;
    return inside(node) ? element?.closest("a") ?? null : null;
  };

  const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("[data-command]"));
  const refresh = () => {
    if (!inside(document.getSelection()?.anchorNode ?? null)) return;
    buttons.forEach((button) => {
      const command = button.dataset.command ?? "";
      if (!button.hasAttribute("aria-pressed")) return;
      let on = false;
      try {
        on = command === "quote" ? Boolean(blockquoteAt()) : document.queryCommandState(command);
      } catch {
        on = false;
      }
      button.setAttribute("aria-pressed", String(on));
    });
  };

  // Clicking a toolbar button must not take the selection out of the text.
  toolbar.addEventListener("mousedown", (event) => event.preventDefault());

  let savedRange: Range | null = null;
  const closeLink = () => {
    if (!linkBar) return;
    linkBar.hidden = true;
    toolbar.querySelector('[data-command="link"]')?.setAttribute("aria-expanded", "false");
  };
  const restoreRange = () => {
    rich.focus();
    if (!savedRange) return;
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(savedRange);
  };

  toolbar.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-command]");
    if (!button) return;
    const command = button.dataset.command ?? "";
    if (command === "link") {
      if (!linkBar || !linkUrl) return;
      if (!linkBar.hidden) {
        closeLink();
        rich.focus();
        return;
      }
      const selection = document.getSelection();
      savedRange = selection && selection.rangeCount && inside(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
      linkUrl.value = linkAt()?.getAttribute("href") ?? "";
      linkBar.hidden = false;
      button.setAttribute("aria-expanded", "true");
      linkUrl.focus();
      return;
    }
    rich.focus();
    if (command === "quote") exec(blockquoteAt() ? "outdent" : "formatBlock", "blockquote");
    else exec(command);
    sync();
    refresh();
  });

  const applyLink = () => {
    if (!linkUrl) return;
    let url = linkUrl.value.trim();
    if (!url) return;
    if (!/^(https?:\/\/|mailto:)/i.test(url)) url = /^[^\s@]+@[^\s@]+$/.test(url) ? `mailto:${url}` : `https://${url}`;
    restoreRange();
    const selection = document.getSelection();
    if (selection?.isCollapsed && !linkAt()) {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.textContent = url.replace(/^mailto:/, "");
      exec("insertHTML", anchor.outerHTML);
    } else {
      if (linkAt()) exec("unlink");
      exec("createLink", url);
    }
    closeLink();
    sync();
  };
  root.querySelector("[data-link-apply]")?.addEventListener("click", applyLink);
  root.querySelector("[data-link-remove]")?.addEventListener("click", () => {
    restoreRange();
    const link = linkAt();
    if (link) {
      const range = document.createRange();
      range.selectNodeContents(link);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    exec("unlink");
    closeLink();
    sync();
  });
  linkUrl?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      event.stopPropagation();
      applyLink();
    } else if (event.key === "Escape") {
      closeLink();
      restoreRange();
    }
  });

  rich.addEventListener("paste", (event) => {
    const data = event.clipboardData;
    if (!data) return;
    event.preventDefault();
    const html = data.getData("text/html");
    const text = data.getData("text/plain");
    if (html) exec("insertHTML", cleanHtml(html));
    else if (text) exec("insertText", text);
    sync();
  });
  rich.addEventListener("input", sync);
  document.addEventListener("selectionchange", refresh);

  sync();
  return {
    rich,
    isEmpty,
    required,
    focusStart() {
      rich.focus();
      const range = document.createRange();
      range.setStart(rich, 0);
      range.collapse(true);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      rich.scrollTop = 0;
    },
  };
}

/* Compose: the full editor and the reply box under a message share this. */
document.querySelectorAll<HTMLFormElement>("[data-compose]").forEach((form) => {
  const key = form.dataset.draftKey ?? "mail-draft";
  const fields = (form.dataset.draftFields ?? "to,cc,bcc,subject,body,body_html").split(",");
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
  const status = form.querySelector<HTMLElement>("[data-draft-status]");
  const copies = form.querySelector<HTMLElement>("[data-copies]");
  const copiesToggle = form.querySelector<HTMLButtonElement>("[data-copies-toggle]");
  const summary = form.querySelector<HTMLElement>("[data-error-summary]");
  const body = form.querySelector<HTMLTextAreaElement>("[data-body]");
  const sendLabel = form.querySelector<HTMLElement>("[data-send-label]");
  const idleLabel = sendLabel?.textContent ?? "Send";

  const showCopies = () => {
    if (!copies) return;
    copies.hidden = false;
    copiesToggle?.remove();
  };
  copiesToggle?.addEventListener("click", () => {
    showCopies();
    field("cc")?.focus();
  });

  // Restore a saved draft unless the server just handed the form back with an error.
  if (!summary) {
    const saved = store.get(key);
    if (saved) {
      try {
        const draft = JSON.parse(saved) as Record<string, string>;
        fields.forEach((name) => {
          const input = field(name);
          if (input && typeof draft[name] === "string" && draft[name]) input.value = draft[name];
        });
        if (draft.cc || draft.bcc) showCopies();
        if (status && draft.savedAt) status.textContent = `Draft restored from ${draft.savedAt}`;
      } catch {
        store.remove(key);
      }
    }
  }

  const editor = initEditor(form);

  let timer = 0;
  form.addEventListener("input", (event) => {
    if ((event.target as HTMLElement).matches("[data-files]")) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const savedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      store.set(key, JSON.stringify({ ...Object.fromEntries(fields.map((name) => [name, field(name)?.value ?? ""])), savedAt }));
      if (status) status.textContent = `Draft saved ${savedAt}`;
    }, 600);
  });

  form.querySelector("[data-discard]")?.addEventListener("click", () => store.remove(key));

  // Files: list what was picked, allow removing one, and measure against the upload limit.
  const files = form.querySelector<HTMLInputElement>("[data-files]");
  const list = form.querySelector<HTMLUListElement>("[data-files-list]");
  const readout = form.querySelector<HTMLElement>("[data-files-readout]");
  const renderFiles = () => {
    if (!files || !list || !readout) return;
    const picked = Array.from(files.files ?? []);
    const total = picked.reduce((sum, file) => sum + file.size, 0);
    list.replaceChildren(
      ...picked.map((file, index) => {
        const item = document.createElement("li");
        const name = Object.assign(document.createElement("span"), { className: "name", textContent: file.name });
        const size = Object.assign(document.createElement("span"), { className: "size measure", textContent: formatBytes(file.size) });
        const remove = document.createElement("button");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${file.name}`);
        remove.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        remove.addEventListener("click", () => {
          const next = new DataTransfer();
          picked.forEach((kept, keptIndex) => keptIndex !== index && next.items.add(kept));
          files.files = next.files;
          renderFiles();
          files.focus();
        });
        item.append(name, size, remove);
        return item;
      }),
    );
    const over = total > MAX_UPLOAD;
    form.classList.toggle("is-over", over);
    readout.textContent = picked.length
      ? `${picked.length} ${picked.length === 1 ? "file" : "files"} · ${formatBytes(total)} of ${formatBytes(MAX_UPLOAD)}${over ? " · too large to send" : ""}`
      : `Up to ${formatBytes(MAX_UPLOAD)} of files`;
  };
  files?.addEventListener("change", renderFiles);

  // Command or Control with Enter sends from anywhere in the form.
  form.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", (event) => {
    if (form.hasAttribute("data-sending")) {
      event.preventDefault();
      return;
    }
    // The hidden textarea cannot report itself as empty, so the editor answers for it.
    if (editor?.required && editor.isEmpty()) {
      event.preventDefault();
      editor.rich.focus();
      if (status) status.textContent = "Write a reply first.";
      return;
    }
    form.setAttribute("data-sending", "");
    if (sendLabel) sendLabel.textContent = "Sending";
    store.remove(key);
  });
  // Coming back through the history cache should leave the form usable.
  window.addEventListener("pageshow", () => {
    form.removeAttribute("data-sending");
    if (sendLabel) sendLabel.textContent = idleLabel;
  });

  if (summary) {
    summary.focus();
  } else if (form.dataset.focus === "body" && editor) {
    editor.focusStart();
  } else if (form.dataset.focus === "body" && body) {
    body.focus();
    body.setSelectionRange(0, 0);
    body.scrollTop = 0;
  } else if (form.dataset.focus === "to" && !field("to")?.value) {
    field("to")?.focus();
  }
});

/* Installed app and notifications. */
const toast = document.querySelector<HTMLElement>("[data-toast]");
let toastTimer = 0;
const say = (message: string) => {
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 6000);
};

// Chrome offers the install itself from its menu; this puts the same offer where it can be seen.
type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> };
const installButton = document.querySelector<HTMLButtonElement>("[data-install]");
let installPrompt: InstallPrompt | null = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event as InstallPrompt;
  if (installButton) installButton.hidden = false;
});
installButton?.addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  if (installButton) installButton.hidden = true;
  say("Installed. Mail is on your home screen.");
});

// Some browsers only take the server key as bytes.
const keyBytes = (value: string) => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const notifyButton = document.querySelector<HTMLButtonElement>("[data-notify]");
const pushKey = document.querySelector<HTMLMetaElement>('meta[name="mail-push-key"]')?.content;

if ("serviceWorker" in navigator && document.querySelector(".mail-app")) {
  const registration = navigator.serviceWorker.register("/mail/sw.js", { scope: "/mail/" }).catch(() => null);

  if (notifyButton && pushKey && "PushManager" in window && "Notification" in window) {
    const label = notifyButton.querySelector<HTMLElement>("[data-notify-label]");
    const show = (on: boolean) => {
      notifyButton.setAttribute("aria-pressed", String(on));
      if (label) label.textContent = on ? "Notifications on" : "Notify me";
    };
    const current = async () => (await registration)?.pushManager.getSubscription().catch(() => null) ?? null;
    const send = (method: "POST" | "DELETE", body: unknown) =>
      fetch("/mail/push", { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const reason = async (response: Response) => ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? "Something went wrong.";

    notifyButton.hidden = false;
    void current().then((subscription) => show(Boolean(subscription) && Notification.permission === "granted"));

    notifyButton.addEventListener("click", async () => {
      notifyButton.setAttribute("aria-busy", "true");
      try {
        const worker = await registration;
        if (!worker) return say("This browser could not start the background worker notifications need.");
        const existing = await current();

        if (existing && notifyButton.getAttribute("aria-pressed") === "true") {
          await send("DELETE", { endpoint: existing.endpoint }).catch(() => null);
          await existing.unsubscribe();
          show(false);
          return say("Notifications are off on this device.");
        }

        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          return say(permission === "denied" ? "Notifications are blocked for this site. Allow them in the browser's site settings, then try again." : "Notifications were not allowed.");
        }
        const subscription = existing ?? (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) }));
        const response = await send("POST", subscription.toJSON());
        if (!response.ok) {
          await subscription.unsubscribe().catch(() => null);
          show(false);
          return say(await reason(response));
        }
        show(true);
        say("Notifications are on. This device will be told when mail arrives.");
      } catch {
        say("Notifications could not be turned on in this browser.");
      } finally {
        notifyButton.removeAttribute("aria-busy");
      }
    });
  }
}

export {};
