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
const adsStatusNode = document.getElementById("adsStatus");
const adsResults = document.getElementById("adsResults");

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

initAuthGate();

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
  renderAdsMatches(currentAdsMatches);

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

  setAdsStatus(`Найдено объявлений: ${currentAdsMatches.length}${missingSuffix}`, "ok");
});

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
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function setAdsStatus(text, state) {
  adsStatusNode.textContent = text;
  adsStatusNode.className = `status status--${state}`;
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

  drawColumns(headers);
  drawTable(rows, headers);
  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
  setAdsStatus("Можно запускать поиск текстов объявлений", "idle");
  adsResults.innerHTML = '<p class="sub">Нажмите "Найти тексты объявлений".</p>';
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
    return { items: [], foundColumns: [] };
  }

  const items = [];
  rows.forEach((row, index) => {
    const title1 = String(row[columnMap["заголовок_1"]] ?? "").trim();
    const title2 = String(row[columnMap["заголовок_2"]] ?? "").trim();
    const text = String(row[columnMap["текст"]] ?? "").trim();

    if (!title1 && !title2 && !text) return;

    items.push({
      rowNumber: index + 1,
      title1,
      title2,
      text,
    });
  });

  return { items, foundColumns };
}

function renderAdsMatches(items) {
  if (!items.length) {
    adsResults.innerHTML = '<p class="sub">Ничего не найдено.</p>';
    return;
  }

  adsResults.innerHTML = items
    .map(
      (item) => `
        <article class="ads-item">
          <p class="ads-item__meta">Строка: ${item.rowNumber}</p>
          <p><strong>Заголовок 1:</strong> ${escapeHtml(item.title1 || "—")}</p>
          <p><strong>Заголовок 2:</strong> ${escapeHtml(item.title2 || "—")}</p>
          <p><strong>Текст:</strong> ${escapeHtml(item.text || "—")}</p>
        </article>
      `
    )
    .join("");
}

function resolveColumns(headers) {
  return ADS_COLUMN_KEYS.reduce((acc, columnName) => {
    const aliases = ADS_COLUMN_ALIASES[columnName] || [columnName];
    acc[columnName] = findHeaderByAliases(headers, aliases);
    return acc;
  }, {});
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
  const lines = text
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
    const resolved = normalizedToOriginal[normalizeHeader(alias)];
    if (resolved) return resolved;
  }

  return null;
}
