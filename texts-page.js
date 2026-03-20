const fileInput = document.getElementById("fileInput");
const sheetUrlInput = document.getElementById("sheetUrl");
const loadSheetBtn = document.getElementById("loadSheetBtn");
const statusNode = document.getElementById("status");
const rowsInfo = document.getElementById("rowsInfo");
const columnsInfo = document.getElementById("columnsInfo");
const tableHead = document.querySelector("#previewTable thead");
const tableBody = document.querySelector("#previewTable tbody");
const authGateNode = document.getElementById("authGate");

const searchAdsBtn = document.getElementById("searchAdsBtn");
const analyzeBtn = document.getElementById("analyzeBtn");
const adsStatusNode = document.getElementById("adsStatus");
const chatgptStatusNode = document.getElementById("chatgptStatus");
const adsResults = document.getElementById("adsResults");
const siteUrlInput = document.getElementById("siteUrl");
const extraInstructionsInput = document.getElementById("extraInstructions");
const promptPreview = document.getElementById("promptPreview");
const promptInfo = document.getElementById("promptInfo");
const adsResultsInfo = document.getElementById("adsResultsInfo");
const copyPromptBtn = document.getElementById("copyPromptBtn");

const ACTIVE_USER_KEY = "mh_active_user_email";
const EXCEL_DATA_START_ROW_INDEX = 4;
const ADS_COLUMN_KEYS = ["заголовок_1", "заголовок_2", "текст"];
const ADS_COLUMN_ALIASES = {
  заголовок_1: ["заголовок_1", "заголовок 1", "заголовок1"],
  заголовок_2: ["заголовок_2", "заголовок 2", "заголовок2"],
  текст: ["текст"],
};
const ADS_HEADER_SET = new Set(
  Object.values(ADS_COLUMN_ALIASES).flat().map((alias) => normalizeHeader(alias))
);

let currentRows = [];
let currentHeaders = [];
let currentAdsMatches = [];
let currentAdsStats = { total: 0, unique: 0, duplicates: 0 };

initAuthGate();

copyPromptBtn.addEventListener("click", async () => {
  const text = promptPreview.textContent.trim();
  if (!text || text === "Сначала найдите тексты объявлений.") {
    setChatgptStatus("Сначала найдите тексты объявлений", "error");
    return;
  }

  try {
    await copyText(text);
    flashCopyButton(copyPromptBtn, "Копировать запрос");
  } catch {
    setChatgptStatus("Не удалось скопировать запрос", "error");
  }
});

adsResults.addEventListener("click", async (event) => {
  const button = event.target.closest(".copy-icon-btn");
  if (!button) return;

  const index = Number(button.dataset.index);
  const item = currentAdsMatches[index];
  if (!item) return;

  const text = [
    `Заголовок 1: ${item.title1 || "—"}`,
    `Заголовок 2: ${item.title2 || "—"}`,
    `Текст: ${item.text || "—"}`,
  ].join("\n");

  try {
    await copyText(text);
    flashCopyButton(button, "Копировать");
  } catch {
    setAdsStatus("Не удалось скопировать текст объявления", "error");
  }
});

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!requireAuth()) return;

  setStatus("Загружаю файл...", "idle");
  try {
    const rows = await readFileRows(file);
    hydrateFromRows(rows, file.name);
  } catch (error) {
    setStatus(`Ошибка обработки файла: ${error.message}`, "error");
  }
});

loadSheetBtn.addEventListener("click", async () => {
  if (!requireAuth()) return;

  const url = sheetUrlInput.value.trim();
  if (!url) {
    setStatus("Вставьте ссылку на Google Sheets", "error");
    return;
  }

  setStatus("Пробую загрузить Google Sheets...", "idle");

  try {
    const csvUrl = getGoogleSheetsCsvUrl(url);
    const response = await fetch(csvUrl);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const csv = await response.text();
    const rows = parseCsv(csv);
    hydrateFromRows(rows, "Google Sheets");
  } catch {
    setStatus("Не удалось загрузить таблицу. Проверьте доступность документа.", "error");
  }
});

searchAdsBtn.addEventListener("click", () => {
  if (!requireAuth()) return;
  if (!currentRows.length) {
    setAdsStatus("Сначала загрузите данные", "error");
    return;
  }

  const result = extractAdsMatches(currentRows, currentHeaders);
  currentAdsMatches = result.items;
  currentAdsStats = result.stats;
  renderAdsMatches(currentAdsMatches);
  updatePromptPreview();
  analyzeBtn.disabled = !currentAdsMatches.length;

  if (!result.foundColumns.length) {
    setAdsStatus('Не найдены столбцы "заголовок_1", "заголовок_2" и "текст"', "error");
    return;
  }

  if (!currentAdsMatches.length) {
    setAdsStatus("Тексты объявлений не найдены", "error");
    return;
  }

  const missedColumns = ADS_COLUMN_KEYS.filter((name) => !result.foundColumns.includes(name));
  const missingSuffix = missedColumns.length ? ` · Нет столбцов: ${missedColumns.join(", ")}` : "";

  setAdsStatus(
    `Найдено всего: ${currentAdsStats.total} · Уникальных: ${currentAdsStats.unique} · Дублей: ${currentAdsStats.duplicates}${missingSuffix}`,
    "ok"
  );
});

analyzeBtn.addEventListener("click", async () => {
  if (!requireAuth()) return;
  if (!currentAdsMatches.length) {
    setChatgptStatus("Сначала найдите тексты объявлений", "error");
    return;
  }

  const text = promptPreview.textContent.trim();
  if (!text) {
    setChatgptStatus("Не удалось собрать текст запроса", "error");
    return;
  }

  try {
    await copyText(text);
    window.open("https://chat.openai.com", "_blank", "noopener,noreferrer");
    setChatgptStatus("Текст скопирован. Вставьте его в ChatGPT для анализа.", "ok");
  } catch {
    setChatgptStatus("Не удалось скопировать текст в буфер обмена", "error");
  }
});

siteUrlInput.addEventListener("input", updatePromptPreview);
extraInstructionsInput.addEventListener("input", updatePromptPreview);

function initAuthGate() {
  const isAuth = Boolean(localStorage.getItem(ACTIVE_USER_KEY));
  if (isAuth) {
    authGateNode.textContent = "Вы авторизованы";
    authGateNode.className = "status status--ok";
    return;
  }

  authGateNode.textContent = "Для работы модуля сначала войдите на главной странице";
  authGateNode.className = "status status--error";
  lockControls(true);
}

function requireAuth() {
  const isAuth = Boolean(localStorage.getItem(ACTIVE_USER_KEY));
  if (isAuth) return true;
  setStatus("Требуется авторизация на главной странице", "error");
  return false;
}

function lockControls(isLocked) {
  fileInput.disabled = isLocked;
  sheetUrlInput.disabled = isLocked;
  loadSheetBtn.disabled = isLocked;
  searchAdsBtn.disabled = isLocked;
  analyzeBtn.disabled = isLocked;
  siteUrlInput.disabled = isLocked;
  extraInstructionsInput.disabled = isLocked;
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function setAdsStatus(text, state) {
  adsStatusNode.textContent = text;
  adsStatusNode.className = `status status--${state}`;
}

function setChatgptStatus(text, state) {
  chatgptStatusNode.textContent = text;
  chatgptStatusNode.className = `status status--${state}`;
}

function hydrateFromRows(rows, sourceName) {
  if (!rows.length) {
    setStatus("Файл пустой или в нем нет строк", "error");
    return;
  }

  const headers = Object.keys(rows[0] || {});
  if (!headers.length) {
    setStatus("Не удалось определить заголовки", "error");
    return;
  }

  currentRows = rows;
  currentHeaders = headers;
  currentAdsMatches = [];
  currentAdsStats = { total: 0, unique: 0, duplicates: 0 };

  drawColumns(headers);
  drawTable(rows, headers);
  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
  setAdsStatus("Можно запускать поиск текстов объявлений", "idle");
  setChatgptStatus("Можно копировать текст и открывать ChatGPT", "idle");
  adsResultsInfo.textContent = "0 объявлений";
  adsResults.innerHTML = '<p class="sub">Нажмите "Найти тексты объявлений".</p>';
  updatePromptPreview();
  analyzeBtn.disabled = true;
}

function drawColumns(headers) {
  columnsInfo.innerHTML = "";
  headers.forEach((header) => {
    const chip = document.createElement("span");
    chip.textContent = header;
    columnsInfo.appendChild(chip);
  });
}

function drawTable(rows, headers) {
  tableHead.innerHTML = "";
  tableBody.innerHTML = "";

  const tr = document.createElement("tr");
  headers.forEach((header) => {
    const th = document.createElement("th");
    th.textContent = header;
    tr.appendChild(th);
  });
  tableHead.appendChild(tr);

  rows.slice(0, 25).forEach((row) => {
    const rowEl = document.createElement("tr");
    headers.forEach((header) => {
      const td = document.createElement("td");
      td.textContent = row[header] ?? "";
      rowEl.appendChild(td);
    });
    tableBody.appendChild(rowEl);
  });
}

function extractAdsMatches(rows, headers) {
  const columnMap = resolveColumns(headers);
  const foundColumns = Object.entries(columnMap)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => key);

  if (!foundColumns.length) {
    return {
      items: [],
      foundColumns: [],
      stats: { total: 0, unique: 0, duplicates: 0 },
    };
  }

  const items = [];
  const seenCounts = new Map();
  rows.forEach((row) => {
    const title1 = String(row[columnMap["заголовок_1"]] ?? "").trim();
    const title2 = String(row[columnMap["заголовок_2"]] ?? "").trim();
    const text = String(row[columnMap["текст"]] ?? "").trim();

    if (!title1 && !title2 && !text) return;

    const normalizedKey = [title1, title2, text]
      .map((value) => value.trim().toLowerCase())
      .join("||");
    const nextCount = (seenCounts.get(normalizedKey) || 0) + 1;
    seenCounts.set(normalizedKey, nextCount);

    items.push({
      title1,
      title2,
      text,
      isDuplicate: nextCount > 1,
    });
  });

  const total = items.length;
  const unique = seenCounts.size;
  const duplicates = total - unique;

  return {
    items,
    foundColumns,
    stats: { total, unique, duplicates },
  };
}

function renderAdsMatches(items) {
  adsResultsInfo.textContent = `${items.length} ${getAdsCountLabel(items.length)}`;

  if (!items.length) {
    adsResults.innerHTML = '<p class="sub">Ничего не найдено.</p>';
    return;
  }

  adsResults.innerHTML = "";

  items.forEach((item, index) => {
    const article = document.createElement("article");
    article.className = "ads-item";

    const head = document.createElement("div");
    head.className = "ads-item__head";

    const copyBtn = document.createElement("button");
    copyBtn.className = "copy-icon-btn";
    copyBtn.type = "button";
    copyBtn.dataset.index = String(index);
    copyBtn.setAttribute("aria-label", "Копировать");
    copyBtn.title = "Копировать";
    copyBtn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 9h10v10H9z"></path>
        <path d="M5 5h10v2H7v8H5z"></path>
      </svg>
    `;

    const badge = document.createElement("div");
    badge.className = item.isDuplicate
      ? "image-badge image-badge--dup"
      : "image-badge image-badge--uniq";
    badge.textContent = item.isDuplicate ? "Дубль" : "Уникально";

    head.appendChild(copyBtn);
    head.appendChild(badge);
    article.appendChild(head);

    article.appendChild(createAdsParagraph("Заголовок 1", item.title1 || "—"));
    article.appendChild(createAdsParagraph("Заголовок 2", item.title2 || "—"));
    article.appendChild(createAdsParagraph("Текст", item.text || "—"));

    adsResults.appendChild(article);
  });
}

function updatePromptPreview() {
  const siteUrl = siteUrlInput.value.trim();
  const extraInstructions = extraInstructionsInput.value.trim();
  const uniqueAds = currentAdsMatches.filter((item) => !item.isDuplicate);
  const count = uniqueAds.length;

  promptInfo.textContent = `Готово объявлений для анализа: ${count}`;

  if (!count) {
    promptPreview.textContent = "Сначала найдите тексты объявлений.";
    return;
  }

  const blocks = [
    `<div>Проанализируй рекламные объявления.</div>`,
    `<div>${
      siteUrl
        ? `Для каждого объявления на основе ссылки на сайт ${escapeHtml(siteUrl)}:`
        : "Для каждого объявления:"
    }</div>`,
    `<div>* оцени силу по шкале 1-10<br />* найди слабые места<br />* предложи улучшенную версию</div>`,
  ];

  if (extraInstructions) {
    blocks.push(
      `<div>Дополнительные инструкции:<br />${escapeHtml(extraInstructions).replace(/\n/g, "<br />")}</div>`
    );
  }

  blocks.push("<div>Объявления:</div>");
  blocks.push(
    uniqueAds
      .map(
        (item, index) =>
          `<div><strong class="prompt-preview__variant">Вариант ${index + 1}</strong><br />Заголовок 1: ${escapeHtml(item.title1 || "—")}<br />Заголовок 2: ${escapeHtml(item.title2 || "—")}<br />Текст: ${escapeHtml(item.text || "—")}</div>`
      )
      .join("<br />")
  );

  promptPreview.innerHTML = blocks.join("<br />");
}

function resolveColumns(headers) {
  return ADS_COLUMN_KEYS.reduce((acc, columnName) => {
    const aliases = ADS_COLUMN_ALIASES[columnName] || [columnName];
    acc[columnName] = findHeaderByAliases(headers, aliases);
    return acc;
  }, {});
}

function getAdsCountLabel(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) return "объявление";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "объявления";
  return "объявлений";
}

function createAdsParagraph(label, value) {
  const paragraph = document.createElement("p");
  const strong = document.createElement("strong");
  strong.textContent = `${label}:`;
  paragraph.appendChild(strong);
  paragraph.appendChild(document.createTextNode(` ${value}`));
  return paragraph;
}

function flashCopyButton(button, label) {
  button.classList.add("copy-icon-btn--done");
  button.setAttribute("aria-label", "Скопировано");
  button.title = "Скопировано";
  clearTimeout(button._copyTimer);
  button._copyTimer = setTimeout(() => {
    button.classList.remove("copy-icon-btn--done");
    button.setAttribute("aria-label", label);
    button.title = label;
  }, 1200);
}

function readFileRows(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));

    reader.onload = (event) => {
      try {
        const isCsv = file.name.toLowerCase().endsWith(".csv");
        if (isCsv) {
          resolve(parseCsv(event.target?.result));
          return;
        }

        const data = new Uint8Array(event.target?.result);
        const workbook = XLSX.read(data, { type: "array" });
        const extractedBySheet = workbook.SheetNames.map((sheetName) => {
          const sheet = workbook.Sheets[sheetName];
          const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
          return extractRowsFromMatrix(matrix);
        });

        const withAdsColumns = extractedBySheet.find((rows) => {
          if (!rows.length) return false;
          const map = resolveColumns(Object.keys(rows[0] || {}));
          return Boolean(map["заголовок_1"] || map["заголовок_2"] || map["текст"]);
        });

        const best = withAdsColumns || extractedBySheet.find((rows) => rows.length) || [];
        resolve(best);
      } catch (error) {
        reject(error);
      }
    };

    if (file.name.toLowerCase().endsWith(".csv")) {
      reader.readAsText(file, "utf-8");
    } else {
      reader.readAsArrayBuffer(file);
    }
  });
}

function extractRowsFromMatrix(matrix) {
  const rows = matrix.map((row) => row.map((cell) => String(cell ?? "").trim()));
  const dataScopeRows = rows.slice(EXCEL_DATA_START_ROW_INDEX);
  if (!dataScopeRows.length) return [];

  const headerIndex = findHeaderRowIndex(dataScopeRows);
  const headerRow = dataScopeRows[headerIndex];
  const dataRows = dataScopeRows.slice(headerIndex + 1);
  const maxLen = Math.max(headerRow.length, ...dataRows.map((row) => row.length), 0);
  const usedIndexes = [];

  for (let i = 0; i < maxLen; i += 1) {
    const headerCell = String(headerRow[i] ?? "").trim();
    const hasData = dataRows.some((row) => String(row[i] ?? "").trim() !== "");
    if (headerCell || hasData) usedIndexes.push(i);
  }

  const headers = usedIndexes.map(
    (idx, out) => String(headerRow[idx] ?? "").trim() || `column_${out + 1}`
  );

  return dataRows
    .filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""))
    .map((row) =>
      headers.reduce((acc, header, idx) => {
        acc[header] = row[usedIndexes[idx]] ?? "";
        return acc;
      }, {})
    );
}

function findHeaderRowIndex(rows) {
  let bestIndex = 0;
  let bestScore = -1;

  rows.forEach((row, index) => {
    const normalized = row.map((cell) => normalizeHeader(cell));
    const filled = normalized.filter(Boolean).length;
    if (filled < 2) return;

    const hasAdsHeader = normalized.some((cell) => ADS_HEADER_SET.has(cell));
    const emptyLike = normalized.filter((cell) => cell.startsWith("__empty")).length;
    const score = (hasAdsHeader ? 100 : 0) + filled - emptyLike * 2;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  return bestIndex;
}

function parseCsv(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  const headers = splitCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = splitCsvLine(line);
    return headers.reduce((row, header, idx) => {
      row[header] = values[idx] ?? "";
      return row;
    }, {});
  });
}

function splitCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  result.push(current.trim());
  return result;
}

function getGoogleSheetsCsvUrl(url) {
  const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch) throw new Error("Invalid URL");

  const sheetId = idMatch[1];
  const gidMatch = url.match(/[?&]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : "0";
  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeHeader(value) {
  return String(value).trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function findHeaderByAliases(headers, aliases) {
  const normalizedToOriginal = headers.reduce((acc, header) => {
    acc[normalizeHeader(header)] = header;
    return acc;
  }, {});

  for (const alias of aliases) {
    const normalizedAlias = normalizeHeader(alias);
    if (normalizedToOriginal[normalizedAlias]) {
      return normalizedToOriginal[normalizedAlias];
    }
  }

  return null;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "absolute";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}
