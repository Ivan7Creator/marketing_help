const fileInput = document.getElementById("fileInput");
const sheetUrlInput = document.getElementById("sheetUrl");
const loadSheetBtn = document.getElementById("loadSheetBtn");
const statusNode = document.getElementById("status");
const rowsInfo = document.getElementById("rowsInfo");
const columnsInfo = document.getElementById("columnsInfo");
const tableHead = document.querySelector("#previewTable thead");
const tableBody = document.querySelector("#previewTable tbody");
const authGateNode = document.getElementById("authGate");

const findMinusBtn = document.getElementById("findMinusBtn");
const analyzeBtn = document.getElementById("analyzeBtn");
const minusStatusNode = document.getElementById("minusStatus");
const chatgptStatusNode = document.getElementById("chatgptStatus");
const siteUrlInput = document.getElementById("siteUrl");
const extraInstructionsInput = document.getElementById("extraInstructions");
const minusOutput = document.getElementById("minusOutput");
const minusCountInfo = document.getElementById("minusCountInfo");
const promptPreview = document.getElementById("promptPreview");
const promptInfo = document.getElementById("promptInfo");
const copyPromptBtn = document.getElementById("copyPromptBtn");
const copyMinusListBtn = document.getElementById("copyMinusListBtn");

const ACTIVE_USER_KEY = "mh_active_user_email";
const EXCEL_DATA_START_ROW_INDEX = 4;
const TARGET_LABEL = "минус-фразы на кампанию";

let currentRows = [];
let currentHeaders = [];
let currentMatrices = [];
let currentMinusPhrases = [];

initAuthGate();

copyPromptBtn.addEventListener("click", async () => {
  const text = buildPromptText();
  if (!text) {
    setChatgptStatus("Сначала найдите минус-фразы", "error");
    return;
  }

  try {
    await copyText(text);
    flashCopyButton(copyPromptBtn, "Копировать запрос");
  } catch {
    setChatgptStatus("Не удалось скопировать запрос", "error");
  }
});

copyMinusListBtn.addEventListener("click", async () => {
  if (!currentMinusPhrases.length) {
    setMinusStatus("Сначала найдите минус-фразы", "error");
    return;
  }

  try {
    await copyText(currentMinusPhrases.map((item) => `- ${item}`).join("\n"));
    flashCopyButton(copyMinusListBtn, "Копировать минус-фразы");
  } catch {
    setMinusStatus("Не удалось скопировать список минус-фраз", "error");
  }
});

minusOutput.addEventListener("click", async (event) => {
  const button = event.target.closest(".copy-icon-btn");
  if (!button) return;

  const index = Number(button.dataset.index);
  const item = currentMinusPhrases[index];
  if (!item) return;

  try {
    await copyText(item);
    flashCopyButton(button, "Копировать минус-фразу");
  } catch {
    setMinusStatus("Не удалось скопировать минус-фразу", "error");
  }
});

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!requireAuth()) return;

  setStatus("Загружаю файл...", "idle");
  try {
    const payload = await readInputPayload(file);
    hydrateFromPayload(payload, file.name);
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
    const payload = readCsvPayload(csv);
    hydrateFromPayload(payload, "Google Sheets");
  } catch {
    setStatus("Не удалось загрузить таблицу. Проверьте доступность документа.", "error");
  }
});

findMinusBtn.addEventListener("click", () => {
  if (!requireAuth()) return;
  if (!currentMatrices.length) {
    setMinusStatus("Сначала загрузите данные", "error");
    return;
  }

  const result = extractMinusPhrases(currentMatrices);
  currentMinusPhrases = result.items;

  updatePromptPreview();
  renderMinusOutput(currentMinusPhrases);
  analyzeBtn.disabled = !currentMinusPhrases.length;

  if (!currentMinusPhrases.length) {
    setMinusStatus('Не удалось найти минус-фразы рядом с блоком "Минус-фразы на кампанию"', "error");
    return;
  }

  setMinusStatus(`Найдено минус-фраз: ${currentMinusPhrases.length}`, "ok");
});

analyzeBtn.addEventListener("click", async () => {
  if (!requireAuth()) return;
  if (!currentMinusPhrases.length) {
    setChatgptStatus("Сначала найдите минус-фразы", "error");
    return;
  }

  const text = buildPromptText();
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
  findMinusBtn.disabled = isLocked;
  analyzeBtn.disabled = isLocked;
  siteUrlInput.disabled = isLocked;
  extraInstructionsInput.disabled = isLocked;
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function setMinusStatus(text, state) {
  minusStatusNode.textContent = text;
  minusStatusNode.className = `status status--${state}`;
}

function setChatgptStatus(text, state) {
  chatgptStatusNode.textContent = text;
  chatgptStatusNode.className = `status status--${state}`;
}

function hydrateFromPayload(payload, sourceName) {
  const { rows, headers, matrices } = payload;
  if (!rows.length || !headers.length) {
    setStatus("Не удалось определить заголовки", "error");
    return;
  }

  currentRows = rows;
  currentHeaders = headers;
  currentMatrices = matrices;
  currentMinusPhrases = [];

  drawColumns(headers);
  drawTable(rows, headers);
  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
  setMinusStatus("Можно запускать поиск минус-фраз", "idle");
  setChatgptStatus("Можно копировать текст и открывать ChatGPT", "idle");
  renderMinusOutput([]);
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

async function readInputPayload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));

    reader.onload = (event) => {
      try {
        const isCsv = file.name.toLowerCase().endsWith(".csv");
        if (isCsv) {
          resolve(readCsvPayload(String(event.target?.result || "")));
          return;
        }

        const data = new Uint8Array(event.target?.result);
        const workbook = XLSX.read(data, { type: "array" });
        const matrices = workbook.SheetNames.map((sheetName) => {
          const sheet = workbook.Sheets[sheetName];
          const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
          return {
            name: sheetName,
            matrix: matrix.map((row) => row.map((cell) => String(cell ?? "").trim())),
          };
        });

        const firstWithRows = matrices.find((entry) => entry.matrix.some((row) => row.some(Boolean))) || matrices[0];
        const previewRows = firstWithRows ? extractRowsFromMatrix(firstWithRows.matrix) : [];
        const headers = Object.keys(previewRows[0] || {});

        resolve({ rows: previewRows, headers, matrices });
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

function readCsvPayload(csv) {
  const matrix = parseCsvToMatrix(csv);
  const rows = extractRowsFromMatrix(matrix);
  const headers = Object.keys(rows[0] || {});
  return {
    rows,
    headers,
    matrices: [{ name: "Google Sheets", matrix }],
  };
}

function extractMinusPhrases(matrices) {
  const candidates = [];

  matrices.forEach((sheet) => {
    const matrix = sheet.matrix || [];
    matrix.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        const value = String(cell || "").trim();
        if (!value) return;

        if (normalizeText(value).includes(normalizeText(TARGET_LABEL))) {
          collectNearbyCandidates(matrix, rowIndex, colIndex).forEach((candidate) => {
            candidates.push(candidate);
          });
        }
      });
    });
  });

  if (!candidates.length) {
    matrices.forEach((sheet) => {
      (sheet.matrix || []).forEach((row) => {
        row.forEach((cell) => {
          const value = String(cell || "").trim();
          if (looksLikeMinusPhraseCell(value)) candidates.push(value);
        });
      });
    });
  }

  const unique = [];
  const seen = new Set();

  candidates.forEach((value) => {
    splitMinusPhrases(value).forEach((phrase) => {
      const key = normalizeText(phrase);
      if (!key || seen.has(key)) return;
      seen.add(key);
      unique.push(phrase);
    });
  });

  return { items: unique };
}

function collectNearbyCandidates(matrix, rowIndex, colIndex) {
  const result = [];
  for (let rowShift = -1; rowShift <= 1; rowShift += 1) {
    for (let colShift = -1; colShift <= 2; colShift += 1) {
      if (rowShift === 0 && colShift === 0) continue;
      const row = matrix[rowIndex + rowShift];
      if (!row) continue;
      const value = String(row[colIndex + colShift] ?? "").trim();
      if (!looksLikeMinusPhraseCell(value)) continue;
      result.push(value);
    }
  }
  return result;
}

function looksLikeMinusPhraseCell(value) {
  const text = String(value || "").trim();
  if (!text) return false;
  const normalized = normalizeText(text);
  if (normalized.includes(normalizeText(TARGET_LABEL))) return false;
  if (text.length < 3) return false;
  return /\n|;|,|\||(?:^|\s)[—-]\s*/.test(text);
}

function splitMinusPhrases(value) {
  const text = String(value || "")
    .replace(/\r/g, "\n")
    .replace(/[|;,]/g, "\n")
    .replace(/(?:^|\s)[—-]\s*/g, "\n")
    .trim();

  return text
    .split(/\n+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => normalizeText(item) !== normalizeText(TARGET_LABEL));
}

function renderMinusOutput(items) {
  if (!items.length) {
    minusOutput.textContent = "Найденные минус-фразы появятся здесь.";
    minusCountInfo.textContent = "0 строк";
    return;
  }

  minusOutput.innerHTML = items
    .map(
      (item, index) =>
        `<div class="minus-phrase-item"><span class="minus-phrase-item__dash">-</span><span class="minus-phrase-item__text">${escapeHtml(item)}</span><button class="copy-icon-btn copy-icon-btn--small" type="button" data-index="${index}" aria-label="Копировать минус-фразу" title="Копировать минус-фразу"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9h10v10H9z"></path><path d="M5 5h10v2H7v8H5z"></path></svg></button></div>`
    )
    .join("");
  minusCountInfo.textContent = `${items.length} строк`;
}

function updatePromptPreview() {
  const count = currentMinusPhrases.length;

  promptInfo.textContent = `Готово минус-фраз для анализа: ${count}`;

  if (!count) {
    promptPreview.textContent = "Сначала найдите минус-фразы.";
    return;
  }

  promptPreview.innerHTML = buildPromptPreviewHtml();
}

function buildPromptText() {
  const siteUrl = siteUrlInput.value.trim();
  const extraInstructions = extraInstructionsInput.value.trim();

  if (!currentMinusPhrases.length) {
    return "";
  }

  const parts = [
    "Проанализируй данный список минус слов и фраз на предмет, не противоречат ли они логике продаваемого продукта и не сужают ли целевую аудиторию.",
  ];

  if (siteUrl) {
    parts.push(`Ссылка на сайт: ${siteUrl}`);
  }

  if (extraInstructions) {
    parts.push(`Дополнительные инструкции:\n${extraInstructions}`);
  }

  parts.push("Минус-слова и фразы:");
  parts.push(currentMinusPhrases.map((item) => `- ${item}`).join("\n"));

  return parts.join("\n\n").trim();
}

function buildPromptPreviewHtml() {
  const siteUrl = siteUrlInput.value.trim();
  const extraInstructions = extraInstructionsInput.value.trim();
  const blocks = [
    `<div>Проанализируй данный список минус слов и фраз на предмет, не противоречат ли они логике продаваемого продукта и не сужают ли целевую аудиторию.</div>`,
  ];

  if (siteUrl) {
    blocks.push(`<div>Ссылка на сайт: ${escapeHtml(siteUrl)}</div>`);
  }

  if (extraInstructions) {
    blocks.push(
      `<div>Дополнительные инструкции:<br />${escapeHtml(extraInstructions).replace(/\n/g, "<br />")}</div>`
    );
  }

  blocks.push(`<div><strong class="prompt-preview__variant">Минус-слова и фразы</strong></div>`);
  blocks.push(
    currentMinusPhrases
      .map(
        (item) =>
          `<div class="minus-phrase-item"><span class="minus-phrase-item__dash">-</span><span class="minus-phrase-item__text">${escapeHtml(item)}</span></div>`
      )
      .join("")
  );

  return blocks.join("<br />");
}

function extractRowsFromMatrix(matrix) {
  const rows = matrix.map((row) => row.map((cell) => String(cell ?? "").trim()));
  const dataScopeRows = rows.slice(EXCEL_DATA_START_ROW_INDEX);
  const sourceRows = dataScopeRows.length ? dataScopeRows : rows;
  if (!sourceRows.length) return [];

  const headerIndex = findBestHeaderRowIndex(sourceRows);
  const headerRow = sourceRows[headerIndex] || [];
  const dataRows = sourceRows.slice(headerIndex + 1);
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

function findBestHeaderRowIndex(rows) {
  let bestIndex = 0;
  let bestScore = -1;

  rows.forEach((row, index) => {
    const normalized = row.map((cell) => normalizeText(cell)).filter(Boolean);
    const filled = normalized.length;
    if (!filled) return;

    const score = filled - normalized.filter((cell) => cell.startsWith("column")).length;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  return bestIndex;
}

function parseCsvToMatrix(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map(splitCsvLine);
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

function normalizeText(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/["'`]+/g, "")
    .replace(/\s+/g, " ");
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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
