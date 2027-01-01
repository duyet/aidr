import { readCachedDigest } from "./api.js";
import { t, uiLang } from "./i18n.js";
import {
  ACCENTS,
  allowCustomApiBase,
  BILINGUAL_FIRSTS,
  DEFAULT_SETTINGS,
  DENSITIES,
  ensureHostPermission,
  FEED_DAYS,
  FEED_VIEWS,
  HIGHLIGHTS,
  isDarkAppearance,
  LAYOUTS,
  NEWS_COLS,
  resolveFeedView,
  SUMMARY_LENGTHS,
  saveSettings,
  TLDR_COLS,
  TLDR_VIEWS,
} from "./settings.js";
import { track } from "./track.js";

const TLDR_COUNTS = [8, 12, 16];
const FONTS = ["sans", "serif"];
const BG_SWATCHES = [
  { key: "default", color: "var(--background)" },
  { key: "cream", color: "#faf6ec" },
  { key: "gray", color: "#d9d9d6" },
  { key: "dark", color: "#2a2a28" },
  { key: "black", color: "#000000" },
];
const ACCENT_COLORS = {
  yellow: "#F5C518",
  blue: "#4C8DFF",
  green: "#2BB673",
  rose: "#F0527A",
  violet: "#8B5CF6",
};
const cap = (value) => value[0].toUpperCase() + value.slice(1);
const FONT_OPTIONS = FONTS.map((value) => ({ value, labelKey: value }));
const LAYOUT_OPTIONS = LAYOUTS.map((value) => ({
  value,
  labelKey: `layout${cap(value)}`,
}));
const HIGHLIGHT_OPTIONS = HIGHLIGHTS.map((value) => ({
  value,
  labelKey: `highlight${cap(value)}`,
}));
const LEAD_OPTIONS = BILINGUAL_FIRSTS.map((value) => ({
  value,
  labelKey: value === "vi" ? "leadVi" : "leadEn",
}));
const FEED_VIEW_OPTIONS = FEED_VIEWS.map((value) => ({
  value,
  labelKey: value === "list" ? "feedViewList" : "feedViewGrid",
}));
const SUMMARY_LENGTH_OPTIONS = SUMMARY_LENGTHS.map((value) => ({
  value,
  labelKey: `summaryLength${value.split("_").map(cap).join("")}`,
}));
const TLDR_VIEW_OPTIONS = TLDR_VIEWS.map((value) => ({
  value,
  labelKey: `tldrView${cap(value)}`,
}));

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "className") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, "");
    else if (value !== false && value != null)
      node.setAttribute(key, String(value));
  }
  for (const child of children) {
    node.append(child);
  }
  return node;
}

function sectionIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("prefs-section-icon");
  const paths = {
    grid: "M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z",
    trending: "M3 17l6-6 4 4 8-8M14 7h7v7",
    sparkles:
      "M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3zM19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14z",
    calendar:
      "M8 2v4M16 2v4M3 10h18M5 6h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  };
  const d = paths[name] || paths.grid;
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function choiceButton(label, pressed, onClick, extraClass = "") {
  return el(
    "button",
    {
      type: "button",
      className: `prefs-choice${pressed ? " is-active" : ""}${extraClass ? ` ${extraClass}` : ""}`,
      "aria-pressed": pressed ? "true" : "false",
      onClick,
    },
    [label]
  );
}

export function mountSettingsPanel(root, settings, onSaved) {
  root.replaceChildren();

  const state = { ...settings, sections: { ...settings.sections } };
  let activeTab = "theme";
  let lengthsOn = false;
  readCachedDigest(state.apiBase, uiLang(state)).then((digest) => {
    if (digest?.features?.summaryLengths !== true || lengthsOn) return;
    lengthsOn = true;
    paint();
  });

  const persist = async ({ repaint = true } = {}) => {
    const allowed = await ensureHostPermission(state.apiBase);
    if (!allowed) return;
    const saved = await saveSettings(state);
    Object.assign(state, saved, { sections: { ...saved.sections } });
    onSaved?.(saved);
    if (repaint) paint();
  };

  const paint = () => {
    root.replaceChildren(buildShell());
  };

  const choiceRow = (options, current, onPick, className = "prefs-grid-3") => {
    const row = el("div", { className });
    for (const option of options) {
      const value = typeof option === "object" ? option.value : option;
      const label =
        typeof option === "object" ? t(state, option.labelKey) : String(option);
      row.append(
        choiceButton(label, current === value, async () => onPick(value))
      );
    }
    return row;
  };

  const toggleRow = (labelKey, key, { repaint = false } = {}) =>
    el("div", { className: "prefs-field" }, [
      el("span", { className: "prefs-label prefs-label-row" }, [
        el("span", {}, [t(state, labelKey)]),
        el("input", {
          type: "checkbox",
          checked: state[key],
          onChange: async (event) => {
            state[key] = event.target.checked;
            await persist({ repaint });
          },
        }),
      ]),
    ]);

  const setDarkMode = async (dark) => {
    if (dark) {
      state.theme = "dark";
      state.bg = state.bg === "black" ? "black" : "dark";
    } else {
      state.theme = "light";
      state.bg =
        state.bg === "cream" || state.bg === "gray" ? state.bg : "default";
    }
    await persist();
  };

  const buildThemeTab = () => {
    const dark = isDarkAppearance(state);

    const skinRow = el("div", { className: "prefs-grid-2" }, [
      choiceButton("AI;DR", state.skin === "aidr", async () => {
        state.skin = "aidr";
        await persist();
      }),
      choiceButton(
        t(state, "layoutNewspaper"),
        state.skin === "newspaper",
        async () => {
          state.skin = "newspaper";
          await persist();
        }
      ),
    ]);

    const appearanceRow = el("div", { className: "prefs-grid-2" }, [
      choiceButton(t(state, "light"), !dark, async () => {
        await setDarkMode(false);
      }),
      choiceButton(t(state, "dark"), dark, async () => {
        await setDarkMode(true);
      }),
    ]);

    const fontRow = el("div", { className: "prefs-font-grid" });
    for (const font of FONTS) {
      const btn = el(
        "button",
        {
          type: "button",
          className: `prefs-font-card${state.font === font ? " is-active" : ""}`,
          "aria-pressed": state.font === font ? "true" : "false",
          onClick: async () => {
            state.font = font;
            await persist();
          },
        },
        [
          el(
            "span",
            {
              className:
                font === "serif"
                  ? "prefs-font-sample prefs-font-serif"
                  : "prefs-font-sample",
            },
            ["Aa"]
          ),
          el("span", { className: "prefs-font-name" }, [
            font === "sans" ? t(state, "sans") : t(state, "serif"),
          ]),
        ]
      );
      fontRow.append(btn);
    }

    const sizePct = Math.round(state.fontSize * 100);
    const sizeValue = el("span", {}, [`${sizePct}%`]);
    const sizeSlider = el("input", {
      type: "range",
      className: "prefs-slider",
      min: "0.85",
      max: "1.25",
      step: "0.05",
      value: String(state.fontSize),
      "aria-label": t(state, "size"),
      onInput: async (event) => {
        state.fontSize = Number(event.target.value);
        sizeValue.textContent = `${Math.round(state.fontSize * 100)}%`;
        await persist({ repaint: false });
      },
    });

    const densityIdx = Math.max(0, DENSITIES.indexOf(state.density));
    const densitySlider = el("input", {
      type: "range",
      className: "prefs-slider",
      min: "0",
      max: String(DENSITIES.length - 1),
      step: "1",
      value: String(densityIdx),
      "aria-label": t(state, "density"),
      onInput: async (event) => {
        state.density =
          DENSITIES[Number(event.target.value)] || DEFAULT_SETTINGS.density;
        await persist({ repaint: false });
      },
    });

    const swatches = el("div", { className: "prefs-swatches" });
    for (const swatch of BG_SWATCHES) {
      swatches.append(
        el("button", {
          type: "button",
          className: `prefs-swatch${state.bg === swatch.key ? " is-active" : ""}`,
          style: `background:${swatch.color}`,
          "aria-label": swatch.key,
          "aria-pressed": state.bg === swatch.key ? "true" : "false",
          onClick: async () => {
            state.bg = swatch.key;
            if (swatch.key === "dark" || swatch.key === "black") {
              state.theme = "dark";
            } else if (state.theme === "dark") {
              state.theme = "light";
            }
            await persist();
          },
        })
      );
    }

    const accentSwatches = el("div", { className: "prefs-swatches" });
    for (const accent of ACCENTS) {
      accentSwatches.append(
        el("button", {
          type: "button",
          className: `prefs-swatch${state.accent === accent ? " is-active" : ""}`,
          style: `background:${ACCENT_COLORS[accent]}`,
          "aria-label": t(state, `accent${cap(accent)}`),
          "aria-pressed": state.accent === accent ? "true" : "false",
          onClick: async () => {
            state.accent = accent;
            await persist();
          },
        })
      );
    }

    return el("div", { className: "prefs-tab-body" }, [
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "theme")]),
        skinRow,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "appearance")]),
        appearanceRow,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "bodyFont")]),
        fontRow,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "headlineFont")]),
        choiceRow(
          FONT_OPTIONS,
          state.headFont,
          async (value) => {
            state.headFont = value;
            await persist();
          },
          "prefs-grid-2"
        ),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label prefs-label-row" }, [
          el("span", {}, [t(state, "size")]),
          sizeValue,
        ]),
        sizeSlider,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "density")]),
        densitySlider,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "background")]),
        swatches,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "layout")]),
        choiceRow(LAYOUT_OPTIONS, state.layout, async (value) => {
          state.layout = value;
          await persist();
        }),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "feedView")]),
        choiceRow(
          FEED_VIEW_OPTIONS,
          resolveFeedView(state.feedView, state.layout),
          async (value) => {
            state.feedView = value;
            await persist();
          },
          "prefs-grid-2"
        ),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "newsCols")]),
        choiceRow(NEWS_COLS, state.newsCols, async (value) => {
          state.newsCols = value;
          await persist();
        }),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "accent")]),
        accentSwatches,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "highlight")]),
        choiceRow(HIGHLIGHT_OPTIONS, state.highlight, async (value) => {
          state.highlight = value;
          await persist();
        }),
      ]),
    ]);
  };

  const buildSettingsTab = () => {
    const countValue = el("span", {}, [String(state.storyCount)]);
    const countSlider = el("input", {
      type: "range",
      className: "prefs-slider",
      min: "1",
      max: "8",
      step: "1",
      value: String(state.storyCount),
      "aria-label": t(state, "storyCount"),
      onInput: async (event) => {
        state.storyCount = Number(event.target.value);
        countValue.textContent = String(state.storyCount);
        await persist({ repaint: false });
      },
    });

    const tldrRow = el("div", { className: "prefs-grid-3" });
    for (const n of TLDR_COUNTS) {
      tldrRow.append(
        choiceButton(String(n), state.tldrCount === n, async () => {
          state.tldrCount = n;
          await persist();
        })
      );
    }

    const langRow = el("div", { className: "prefs-grid-3" }, [
      choiceButton(t(state, "vi"), state.language === "vi", async () => {
        state.language = "vi";
        await persist();
      }),
      choiceButton(t(state, "en"), state.language === "en", async () => {
        state.language = "en";
        await persist();
      }),
      choiceButton(t(state, "both"), state.language === "both", async () => {
        state.language = "both";
        await persist();
      }),
    ]);

    const sectionTiles = [
      { key: "categories", labelKey: "categoriesPreview", icon: "grid" },
      { key: "trending", labelKey: "trendingPreview", icon: "trending" },
      { key: "tldr", labelKey: "tldrPreview", icon: "sparkles" },
      { key: "days", labelKey: "dailyFeedPreview", icon: "calendar" },
    ];
    const grid = el("div", { className: "prefs-tiles" });
    for (const { key, labelKey, icon } of sectionTiles) {
      const on = state.sections[key] !== false;
      const tile = choiceButton(
        "",
        on,
        async () => {
          state.sections[key] = !on;
          track(
            "prefs_change",
            { pref: key, to: on ? "off" : "on" },
            state.apiBase
          );
          await persist();
        },
        " prefs-section-tile"
      );
      tile.replaceChildren(sectionIcon(icon), t(state, labelKey));
      tile.setAttribute(
        "aria-label",
        on ? t(state, "hide") : t(state, labelKey)
      );
      grid.append(tile);
    }
    const checks = grid;

    const fields = [
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "tldrCount")]),
        tldrRow,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "language")]),
        langRow,
      ]),
      toggleRow("bilingual", "bilingual"),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "bilingualLead")]),
        choiceRow(
          LEAD_OPTIONS,
          state.bilingualFirst,
          async (value) => {
            state.bilingualFirst = value;
            await persist();
          },
          "prefs-grid-2"
        ),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "tldrCols")]),
        choiceRow(TLDR_COLS, state.tldrCols, async (value) => {
          state.tldrCols = value;
          await persist();
        }),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "tldrView")]),
        choiceRow(
          TLDR_VIEW_OPTIONS,
          state.tldrView,
          async (value) => {
            state.tldrView = value;
            await persist();
          },
          "prefs-grid-2"
        ),
      ]),
      toggleRow("thumbs", "thumbs"),
      toggleRow("summaries", "summaries"),
      ...(lengthsOn
        ? [
            el("div", { className: "prefs-field" }, [
              el("span", { className: "prefs-label" }, [
                t(state, "summaryLength"),
              ]),
              choiceRow(
                SUMMARY_LENGTH_OPTIONS,
                state.summaryLength,
                async (value) => {
                  state.summaryLength = value;
                  await persist();
                }
              ),
            ]),
          ]
        : []),
      toggleRow("votes", "votes"),
      toggleRow("rail", "rail"),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "feedDays")]),
        choiceRow(FEED_DAYS, state.feedDays, async (value) => {
          state.feedDays = value;
          await persist();
        }),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label prefs-label-row" }, [
          el("span", {}, [t(state, "storyCount")]),
          countValue,
        ]),
        countSlider,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label" }, [t(state, "sections")]),
        checks,
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label prefs-label-row" }, [
          el("span", {}, [t(state, "showFooter")]),
          el(
            "input",
            {
              type: "checkbox",
              checked: state.showFooter,
              onChange: async (event) => {
                state.showFooter = event.target.checked;
                await persist({ repaint: false });
              },
            },
            []
          ),
        ]),
      ]),
      el("div", { className: "prefs-field" }, [
        el("span", { className: "prefs-label prefs-label-row" }, [
          el("span", {}, [t(state, "bilingualDialog")]),
          el(
            "input",
            {
              type: "checkbox",
              checked: state.bilingualDialog,
              onChange: async (event) => {
                state.bilingualDialog = event.target.checked;
                await persist({ repaint: false });
              },
            },
            []
          ),
        ]),
      ]),
    ];

    const manifest =
      typeof globalThis.chrome?.runtime?.getManifest === "function"
        ? globalThis.chrome.runtime.getManifest()
        : null;
    if (allowCustomApiBase(manifest)) {
      const apiInput = el("input", {
        type: "url",
        className: "prefs-input",
        value: state.apiBase,
        spellcheck: "false",
      });
      apiInput.addEventListener("change", async () => {
        state.apiBase = apiInput.value;
        await persist({ repaint: false });
      });
      fields.push(
        el("div", { className: "prefs-field" }, [
          el("span", { className: "prefs-label" }, [t(state, "apiBase")]),
          apiInput,
        ])
      );
    }

    return el("div", { className: "prefs-tab-body" }, fields);
  };

  const buildShell = () => {
    const tabs = el("div", { className: "prefs-tabs", role: "tablist" }, [
      el(
        "button",
        {
          type: "button",
          role: "tab",
          className: `prefs-tab${activeTab === "theme" ? " is-active" : ""}`,
          "aria-selected": activeTab === "theme" ? "true" : "false",
          onClick: () => {
            activeTab = "theme";
            paint();
          },
        },
        [t(state, "theme")]
      ),
      el(
        "button",
        {
          type: "button",
          role: "tab",
          className: `prefs-tab${activeTab === "settings" ? " is-active" : ""}`,
          "aria-selected": activeTab === "settings" ? "true" : "false",
          onClick: () => {
            activeTab = "settings";
            paint();
          },
        },
        [t(state, "settings")]
      ),
    ]);

    const body =
      activeTab === "settings" ? buildSettingsTab() : buildThemeTab();

    return el("div", { className: "prefs-panel" }, [tabs, body]);
  };

  paint();
}

export function bindPrefsPopover({ getSettings, onChange, triggers }) {
  let openBtn = null;
  let dialog = null;

  const place = () => {
    if (!dialog || !openBtn) return;
    const rect = openBtn.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 24);
    let left = rect.right - width;
    left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
    const top = rect.bottom + 8;
    dialog.style.width = `${width}px`;
    dialog.style.left = `${left}px`;
    dialog.style.top = `${top}px`;
    requestAnimationFrame(() => {
      if (!dialog) return;
      const box = dialog.getBoundingClientRect();
      if (box.bottom > window.innerHeight - 12) {
        dialog.style.top = `${Math.max(12, rect.top - box.height - 8)}px`;
      }
    });
  };

  const close = () => {
    if (dialog) {
      dialog.remove();
      dialog = null;
    }
    openBtn = null;
    for (const btn of triggers) {
      btn?.setAttribute("aria-expanded", "false");
    }
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  };

  const open = (btn) => {
    if (openBtn === btn && dialog) {
      close();
      return;
    }
    close();
    openBtn = btn;
    dialog = el("div", {
      className: "prefs-dialog",
      role: "dialog",
      "aria-label": t(getSettings(), "prefsTitle"),
    });
    const root = el("div", { className: "prefs-dialog-root" });
    dialog.append(root);
    document.body.append(dialog);
    btn.setAttribute("aria-expanded", "true");
    mountSettingsPanel(root, getSettings(), onChange);
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
  };

  for (const btn of triggers) {
    if (!btn) continue;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      open(btn);
    });
  }

  document.addEventListener("pointerdown", (event) => {
    if (!dialog) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (dialog.contains(target)) return;
    if (triggers.some((b) => b?.contains(target))) return;
    close();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && dialog) close();
  });

  return { close };
}
