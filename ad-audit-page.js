const fileInput = document.getElementById("fileInput");
const sheetUrlInput = document.getElementById("sheetUrl");
const loadSheetBtn = document.getElementById("loadSheetBtn");
const statusNode = document.getElementById("status");
const rowsInfo = document.getElementById("rowsInfo");
const columnsInfo = document.getElementById("columnsInfo");
const tableHead = document.querySelector("#previewTable thead");
const tableBody = document.querySelector("#previewTable tbody");
const authGateNode = document.getElementById("authGate");

const auditStatusNode = document.getElementById("auditStatus");
const foundFieldsNode = document.getElementById("foundFields");
const fieldsInfoNode = document.getElementById("fieldsInfo");
const auditResultsNode = document.getElementById("auditResults");
const auditInfoNode = document.getElementById("auditInfo");
const editAuditBtn = document.getElementById("editAuditBtn");
const exportAuditBtn = document.getElementById("exportAuditBtn");

const ACTIVE_USER_KEY = "mh_active_user_email";
const EXCEL_DATA_START_ROW_INDEX = 4;
const PREVIEW_LIMIT = 30;

const FIELD_ALIASES = {
  campaign: [
    "кампания",
    "рк",
    "campaign",
    "campaign name",
    "название кампании",
    "тип кампании",
  ],
  adGroup: [
    "группа объявлений",
    "группа",
    "ad group",
    "adgroup",
    "ad group name",
    "название группы",
    "номер группы",
    "id группы",
  ],
  adName: [
    "объявление",
    "ad name",
    "название объявления",
    "ad",
    "объявление/креатив",
    "id объявления",
    "номер объявления",
  ],
  title1: ["заголовок_1", "заголовок 1", "заголовок1"],
  title2: ["заголовок_2", "заголовок 2", "заголовок2"],
  text: ["текст", "текст объявления", "description", "описание"],
  image: ["изображение", "image", "image url", "картинка"],
  finalUrl: ["ссылка", "url", "final url", "посадочная страница", "landing page"],
  displayUrl: ["отображаемая ссылка", "display url", "displayurl", "отобр. ссылка"],
  sitelinkTitles: ["заголовки быстрых ссылок", "быстрые ссылки заголовки", "sitelink titles"],
  sitelinkDescriptions: [
    "описания быстрых ссылок",
    "быстрые ссылки описания",
    "sitelink descriptions",
  ],
  sitelinkUrls: ["адреса быстрых ссылок", "быстрые ссылки адреса", "sitelink urls", "sitelink url"],
  callouts: ["уточнения", "callouts", "дополнения"],
};

const FIELD_LABELS = {
  campaign: "Кампания",
  adGroup: "Группа объявлений",
  adName: "Объявление",
  title1: "Заголовок 1",
  title2: "Заголовок 2",
  text: "Текст",
  image: "Изображение",
  finalUrl: "Ссылка",
  displayUrl: "Отображаемая ссылка",
  sitelinkTitles: "Заголовки быстрых ссылок",
  sitelinkDescriptions: "Описания быстрых ссылок",
  sitelinkUrls: "Адреса быстрых ссылок",
  callouts: "Уточнения",
};
const FIELD_HEADER_SET = new Set(
  Object.values(FIELD_ALIASES).flat().map((alias) => normalizeHeader(alias))
);

let currentRows = [];
let currentHeaders = [];
let currentAuditItems = [];
let currentSourceMeta = null;
let currentColumnMap = {};
let isEditMode = false;

initAuthGate();

editAuditBtn.addEventListener("click", () => {
  if (!currentAuditItems.length) return;
  isEditMode = !isEditMode;
  syncEditButton();
  renderAuditItems(currentAuditItems);
});

exportAuditBtn.addEventListener("click", () => {
  if (!currentAuditItems.length) {
    setAuditStatus("Сначала загрузите и подготовьте объявления", "error");
    return;
  }

  try {
    exportAuditItems(currentAuditItems);
    setAuditStatus("Отредактированные объявления скачаны в XLSX", "ok");
  } catch {
    setAuditStatus("Не удалось скачать отредактированные объявления", "error");
  }
});

auditResultsNode.addEventListener("input", (event) => {
  const field = event.target.closest("[data-field]");
  if (!field) return;

  const index = Number(field.dataset.index);
  const fieldName = field.dataset.field;
  const item = currentAuditItems[index];
  if (!item || !fieldName) return;

  if (isMultiValueField(fieldName)) {
    item[fieldName] = normalizeMultilineValue(event.target.value);
    return;
  }

  item[fieldName] = event.target.value;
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
    const payload = readCsvPayload(csv, "Google Sheets.csv");
    hydrateFromPayload(payload, "Google Sheets");
  } catch {
    setStatus("Не удалось загрузить таблицу. Проверьте доступность документа.", "error");
  }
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
  editAuditBtn.disabled = isLocked;
  exportAuditBtn.disabled = isLocked;
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function setAuditStatus(text, state) {
  auditStatusNode.textContent = text;
  auditStatusNode.className = `status status--${state}`;
}

function hydrateFromPayload(payload, sourceName) {
  const { rows, headers, sourceMeta } = payload;

  if (!rows.length) {
    setStatus("Файл пустой или в нем нет строк", "error");
    return;
  }

  if (!headers.length) {
    setStatus("Не удалось определить заголовки", "error");
    return;
  }

  currentRows = rows;
  currentHeaders = headers;
  currentAuditItems = [];
  currentSourceMeta = sourceMeta;
  currentColumnMap = {};
  isEditMode = false;

  drawColumns(headers);
  drawTable(rows, headers);
  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
  analyzeFile(rows, headers);
}

function analyzeFile(rows, headers) {
  const columnMap = resolveColumns(headers);
  currentColumnMap = columnMap;
  const foundFields = Object.entries(columnMap)
    .filter(([, value]) => Boolean(value))
    .map(([key]) => key);

  if (!foundFields.length && rows.length) {
    const inferredColumnMap = inferColumnsFromData(rows, headers);
    currentColumnMap = inferredColumnMap;
    const inferredFields = Object.entries(inferredColumnMap)
      .filter(([, value]) => Boolean(value))
      .map(([key]) => key);

    renderFoundFields(inferredFields);

    if (!inferredFields.length) {
      auditInfoNode.textContent = "0 объявлений";
      auditResultsNode.innerHTML =
        '<p class="sub">Пока не удалось показать найденные объявления для аудита.</p>';
      setAuditStatus("Не удалось собрать данные для аудита объявлений", "error");
      return;
    }

    const inferredItems = extractAuditItems(rows, inferredColumnMap);
    currentAuditItems = inferredItems.map((item) => ({ ...item }));
    syncEditButton();
    renderAuditItems(currentAuditItems);

    if (!inferredItems.length) {
      setAuditStatus("Подходящие объявления в файле не найдены", "error");
      return;
    }

    setAuditStatus(
      `Найдено объявлений: ${inferredItems.length} · Полей: ${inferredFields.length}`,
      "ok"
    );
    return;
  }

  renderFoundFields(foundFields);

  if (!foundFields.length) {
    auditInfoNode.textContent = "0 объявлений";
    auditResultsNode.innerHTML =
      '<p class="sub">Пока не удалось показать найденные объявления для аудита.</p>';
    setAuditStatus("Не удалось собрать данные для аудита объявлений", "error");
    return;
  }

  const items = extractAuditItems(rows, columnMap);
  currentAuditItems = items.map((item) => ({ ...item }));
  syncEditButton();
  renderAuditItems(currentAuditItems);

  if (!items.length) {
    setAuditStatus("Подходящие объявления в файле не найдены", "error");
    return;
  }

  setAuditStatus(`Найдено объявлений: ${items.length} · Полей: ${foundFields.length}`, "ok");
}

function renderFoundFields(foundFields) {
  fieldsInfoNode.textContent = `${foundFields.length} ${getFieldsLabel(foundFields.length)}`;

  if (!foundFields.length) {
    foundFieldsNode.innerHTML = '<span>Ничего не найдено</span>';
    return;
  }

  foundFieldsNode.innerHTML = "";
  foundFields.forEach((key) => {
    const chip = document.createElement("span");
    chip.textContent = FIELD_LABELS[key];
    foundFieldsNode.appendChild(chip);
  });
}

function renderAuditItems(items) {
  auditInfoNode.textContent = `${items.length} ${getAdsLabel(items.length)}`;

  if (!items.length) {
    editAuditBtn.disabled = true;
    auditResultsNode.innerHTML = '<p class="sub">После загрузки здесь появится то, что найдено в файле.</p>';
    return;
  }

  editAuditBtn.disabled = false;

  auditResultsNode.innerHTML = items
    .map((item, index) => {
      const fields = [
        renderAuditLine("Кампания", item.campaign, index, "campaign"),
        renderAuditLine("Объявление", item.adName, index, "adName"),
        renderAuditLine("Заголовок 1", item.title1, index, "title1"),
        renderAuditLine("Заголовок 2", item.title2, index, "title2"),
        renderAuditLine("Текст", item.text, index, "text"),
        renderAuditLine("Изображение", item.image, index, "image"),
        renderAuditLine("Ссылка", item.finalUrl, index, "finalUrl"),
        renderAuditLine("Отображаемая ссылка", item.displayUrl, index, "displayUrl"),
        renderAuditLine("Заголовки быстрых ссылок", item.sitelinkTitles, index, "sitelinkTitles"),
        renderAuditLine(
          "Описания быстрых ссылок",
          item.sitelinkDescriptions,
          index,
          "sitelinkDescriptions"
        ),
        renderAuditLine("Адреса быстрых ссылок", item.sitelinkUrls, index, "sitelinkUrls"),
        renderAuditLine("Уточнения", item.callouts, index, "callouts"),
      ]
        .filter(Boolean)
        .join("");

      return `
        <article class="ads-item audit-item">
          <div class="ads-item__head">
            <div class="image-badge image-badge--uniq">Объявление ${index + 1}</div>
          </div>
          ${fields}
        </article>
      `;
    })
    .join("");
}

function renderAuditLine(label, value, index, fieldName) {
  const text = String(value || "").trim();
  if (!text && !isEditMode) return "";

  if (!isEditMode && isMultiValueField(fieldName)) {
    const items = splitMultiValue(text);
    if (!items.length) return "";

    return `
      <div class="audit-multi">
        <strong>${label}:</strong>
        <div class="audit-multi__list">
          ${items.map((item) => `<div class="audit-multi__item">${escapeHtml(item)}</div>`).join("")}
        </div>
      </div>
    `;
  }

  if (!isEditMode) {
    return `<p><strong>${label}:</strong> ${escapeHtml(text)}</p>`;
  }

  const isLongField = [
    "text",
    "image",
    "finalUrl",
    "sitelinkTitles",
    "sitelinkDescriptions",
    "sitelinkUrls",
    "callouts",
  ].includes(fieldName);
  const controlValue = isMultiValueField(fieldName) ? splitMultiValue(text).join("\n") : text;
  const control = isLongField
    ? `<textarea class="audit-edit__textarea" data-index="${index}" data-field="${fieldName}">${escapeHtml(controlValue)}</textarea>`
    : `<input class="audit-edit__input" type="text" value="${escapeHtml(controlValue)}" data-index="${index}" data-field="${fieldName}" />`;

  return `
    <div class="audit-edit__row">
      <label class="audit-edit__label">${label}</label>
      ${control}
    </div>
  `;
}

function extractAuditItems(rows, columnMap) {
  const items = [];

  rows.forEach((row, rowIndex) => {
    const item = {
      __sourceRowIndex: rowIndex,
      campaign: pickCell(row, columnMap.campaign),
      adGroup: pickCell(row, columnMap.adGroup),
      adName: pickCell(row, columnMap.adName),
      title1: pickCell(row, columnMap.title1),
      title2: pickCell(row, columnMap.title2),
      text: pickCell(row, columnMap.text),
      image: pickCell(row, columnMap.image),
      finalUrl: pickCell(row, columnMap.finalUrl),
      displayUrl: pickCell(row, columnMap.displayUrl),
      sitelinkTitles: pickCell(row, columnMap.sitelinkTitles),
      sitelinkDescriptions: pickCell(row, columnMap.sitelinkDescriptions),
      sitelinkUrls: pickCell(row, columnMap.sitelinkUrls),
      callouts: pickCell(row, columnMap.callouts),
    };

    if (!Object.values(item).some(Boolean)) return;
    items.push(item);
  });

  return items.slice(0, PREVIEW_LIMIT);
}

function pickCell(row, headerName) {
  if (!headerName) return "";
  return String(row[headerName] ?? "").trim();
}

function resolveColumns(headers) {
  return Object.keys(FIELD_ALIASES).reduce((acc, key) => {
    acc[key] = findHeaderByAliases(headers, FIELD_ALIASES[key]);
    return acc;
  }, {});
}

function inferColumnsFromData(rows, headers) {
  const scoreMap = headers.reduce((acc, header) => {
    acc[header] = scoreHeaderByData(rows, header);
    return acc;
  }, {});
  const picked = {};
  const usedHeaders = new Set();

  Object.keys(FIELD_ALIASES).forEach((fieldName) => {
    const sortedHeaders = [...headers]
      .filter((header) => !usedHeaders.has(header))
      .map((header) => ({ header, score: scoreMap[header]?.[fieldName] || 0 }))
      .sort((a, b) => b.score - a.score);

    const best = sortedHeaders[0];
    if (best && best.score > 0) {
      picked[fieldName] = best.header;
      usedHeaders.add(best.header);
    } else {
      picked[fieldName] = null;
    }
  });

  return picked;
}

function scoreHeaderByData(rows, header) {
  const values = rows
    .slice(0, 50)
    .map((row) => String(row[header] ?? "").trim())
    .filter(Boolean);
  const joined = values.join(" || ").toLowerCase();

  return {
    campaign: /(перформанс|кампан|campaign)/.test(joined) ? 3 : 0,
    adGroup: /(группа|group)/.test(joined) ? 3 : 0,
    adName: /(объяв|164|165|166|167|\d{6,})/.test(joined) ? 2 : 0,
    title1: values.some((v) => v.length > 8 && v.length < 80) ? 1 : 0,
    title2: values.some((v) => v.length > 8 && v.length < 80) ? 1 : 0,
    text: values.some((v) => v.length > 40) ? 3 : 0,
    image: /https?:\/\/.*(image|img|direct)/.test(joined) ? 4 : 0,
    finalUrl: /https?:\/\//.test(joined) ? 3 : 0,
    displayUrl: /[а-яa-z0-9-]{6,}/i.test(joined) && !/https?:\/\//.test(joined) ? 2 : 0,
    sitelinkTitles: /\|\||\|/.test(joined) || values.some((v) => v.split("||").length > 1) ? 3 : 0,
    sitelinkDescriptions:
      values.some((v) => v.length > 40 && v.includes("||")) ? 4 : 0,
    sitelinkUrls:
      /https?:\/\//.test(joined) && (joined.includes("||") || values.some((v) => v.includes("|"))) ? 4 : 0,
    callouts: values.some((v) => v.includes("||") || v.includes(",")) ? 2 : 0,
  };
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

  for (const header of headers) {
    const normalizedHeader = normalizeHeader(header);
    if (!normalizedHeader) continue;

    const hasLooseMatch = aliases.some((alias) => {
      const normalizedAlias = normalizeHeader(alias);
      return (
        normalizedHeader.includes(normalizedAlias) ||
        normalizedAlias.includes(normalizedHeader)
      );
    });

    if (hasLooseMatch) return header;
  }

  return null;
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

function readInputPayload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));

    reader.onload = (event) => {
      try {
        const isCsv = file.name.toLowerCase().endsWith(".csv");
        if (isCsv) {
          resolve(readCsvPayload(String(event.target?.result || ""), file.name));
          return;
        }

        const data = new Uint8Array(event.target?.result);
        const workbook = XLSX.read(data, { type: "array" });
        const extractedBySheet = workbook.SheetNames.map((sheetName) => {
          const sheet = workbook.Sheets[sheetName];
          const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
          return {
            ...extractRowsFromMatrixWithMeta(matrix),
            sheetName,
          };
        });

        const best = chooseBestSheetExtraction(extractedBySheet);
        resolve({
          rows: best.rows,
          headers: best.headers,
          sourceMeta: {
            type: "xlsx",
            workbook,
            fileName: file.name,
            sheetName: best.sheetName,
            matrix: best.matrix,
            headerToSourceIndex: best.headerToSourceIndex,
            rowSourceIndexes: best.rowSourceIndexes,
          },
        });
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

function readCsvPayload(csv, fileName) {
  const extraction = extractRowsFromMatrixWithMeta(parseCsvToMatrix(csv));
  return {
    rows: extraction.rows,
    headers: extraction.headers,
    sourceMeta: {
      type: "csv",
      fileName,
      matrix: extraction.matrix,
      headerToSourceIndex: extraction.headerToSourceIndex,
      rowSourceIndexes: extraction.rowSourceIndexes,
    },
  };
}

function extractRowsFromMatrixWithMeta(matrix) {
  const rows = matrix.map((row) => row.map((cell) => String(cell ?? "").trim()));
  const dataScopeRows = rows.slice(EXCEL_DATA_START_ROW_INDEX);
  const sourceRows = dataScopeRows.length ? dataScopeRows : rows;
  const baseOffset = dataScopeRows.length ? EXCEL_DATA_START_ROW_INDEX : 0;
  if (!sourceRows.length) {
    return {
      rows: [],
      headers: [],
      matrix: rows,
      headerToSourceIndex: {},
      rowSourceIndexes: [],
    };
  }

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
  const headerToSourceIndex = headers.reduce((acc, header, idx) => {
    acc[header] = usedIndexes[idx];
    return acc;
  }, {});
  const extractedRows = [];
  const rowSourceIndexes = [];

  dataRows.forEach((row, rowOffset) => {
    if (!row.some((cell) => String(cell ?? "").trim() !== "")) return;

    extractedRows.push(
      headers.reduce((acc, header, idx) => {
        acc[header] = row[usedIndexes[idx]] ?? "";
        return acc;
      }, {})
    );
    rowSourceIndexes.push(baseOffset + headerIndex + 1 + rowOffset);
  });

  return {
    rows: extractedRows,
    headers,
    matrix: rows,
    headerToSourceIndex,
    rowSourceIndexes,
  };
}

function findBestHeaderRowIndex(rows) {
  let bestIndex = 0;
  let bestScore = -1;

  rows.forEach((row, index) => {
    const normalized = row.map((cell) => normalizeHeader(cell));
    const filled = normalized.filter(Boolean).length;
    if (filled < 2) return;

    const matchedHeaders = normalized.filter((cell) => FIELD_HEADER_SET.has(cell)).length;
    const emptyLike = normalized.filter((cell) => cell.startsWith("__empty")).length;
    const score = matchedHeaders * 100 + filled - emptyLike * 2;

    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  return bestIndex;
}

function parseCsvToMatrix(text) {
  return String(text || "")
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

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/["'`().:;/\\]+/g, "")
    .replace(/[\s_-]+/g, "");
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getAdsLabel(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) return "объявление";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "объявления";
  return "объявлений";
}

function getFieldsLabel(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;

  if (mod10 === 1 && mod100 !== 11) return "поле";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "поля";
  return "полей";
}

function syncEditButton() {
  editAuditBtn.disabled = !currentAuditItems.length;
  exportAuditBtn.disabled = !currentAuditItems.length;
  editAuditBtn.textContent = isEditMode ? "Завершить редактирование" : "Режим редактирования";
}

function exportAuditItems(items) {
  if (!currentSourceMeta) throw new Error("NoSourceMeta");

  if (currentSourceMeta.type === "xlsx") {
    exportEditedWorkbook(items, currentSourceMeta);
    return;
  }

  exportEditedCsv(items, currentSourceMeta);
}

function isMultiValueField(fieldName) {
  return ["sitelinkTitles", "sitelinkDescriptions", "sitelinkUrls", "callouts"].includes(
    fieldName
  );
}

function splitMultiValue(value) {
  return String(value || "")
    .split("||")
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeMultilineValue(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
    .join("||");
}

function exportEditedWorkbook(items, meta) {
  const workbook = meta.workbook;
  const sheet = workbook.Sheets[meta.sheetName];
  if (!sheet) throw new Error("MissingSheet");

  applyEditsToSource(items, meta, (rowIndex, colIndex, value) => {
    const ref = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
    sheet[ref] = { t: "s", v: value };
  });

  XLSX.writeFile(workbook, appendEditedSuffix(meta.fileName || "audit.xlsx"));
}

function exportEditedCsv(items, meta) {
  const matrix = meta.matrix.map((row) => [...row]);

  applyEditsToSource(items, meta, (rowIndex, colIndex, value) => {
    while (!matrix[rowIndex]) matrix[rowIndex] = [];
    matrix[rowIndex][colIndex] = value;
  });

  downloadTextFile(
    appendEditedSuffix(meta.fileName || "audit.csv"),
    serializeCsvMatrix(matrix)
  );
}

function applyEditsToSource(items, meta, writer) {
  items.forEach((item) => {
    const sourceRowIndex = meta.rowSourceIndexes[item.__sourceRowIndex];
    if (sourceRowIndex == null) return;

    Object.keys(currentColumnMap).forEach((fieldName) => {
      const headerName = currentColumnMap[fieldName];
      if (!headerName) return;
      const sourceColIndex = meta.headerToSourceIndex[headerName];
      if (sourceColIndex == null) return;
      writer(sourceRowIndex, sourceColIndex, String(item[fieldName] ?? ""));
    });
  });
}

function chooseBestSheetExtraction(extractions) {
  const enriched = extractions.map((entry) => ({
    entry,
    foundFieldsCount: Object.values(resolveColumns(entry.headers || [])).filter(Boolean).length,
    rowsCount: entry.rows?.length || 0,
  }));

  const withFields = enriched
    .filter((item) => item.foundFieldsCount > 0)
    .sort((a, b) => {
      if (b.foundFieldsCount !== a.foundFieldsCount) {
        return b.foundFieldsCount - a.foundFieldsCount;
      }
      return b.rowsCount - a.rowsCount;
    });

  if (withFields.length) {
    return withFields[0].entry;
  }

  const fallback = enriched.sort((a, b) => b.rowsCount - a.rowsCount)[0]?.entry;
  return (
    fallback || {
      rows: [],
      headers: [],
      matrix: [],
      headerToSourceIndex: {},
      rowSourceIndexes: [],
      sheetName: "",
    }
  );
}

function appendEditedSuffix(fileName) {
  const name = String(fileName || "export.xlsx");
  const dotIndex = name.lastIndexOf(".");
  if (dotIndex === -1) return `${name}_edited`;
  return `${name.slice(0, dotIndex)}_edited${name.slice(dotIndex)}`;
}

function serializeCsvMatrix(matrix) {
  return matrix
    .map((row) =>
      row
        .map((cell) => {
          const value = String(cell ?? "");
          const escaped = value.replaceAll('"', '""');
          return /[",\n]/.test(value) ? `"${escaped}"` : escaped;
        })
        .join(",")
    )
    .join("\n");
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
