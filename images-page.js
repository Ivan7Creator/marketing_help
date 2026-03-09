const fileInput = document.getElementById("fileInput");
const sheetUrlInput = document.getElementById("sheetUrl");
const loadSheetBtn = document.getElementById("loadSheetBtn");
const statusNode = document.getElementById("status");
const rowsInfo = document.getElementById("rowsInfo");
const columnsInfo = document.getElementById("columnsInfo");
const tableHead = document.querySelector("#previewTable thead");
const tableBody = document.querySelector("#previewTable tbody");
const authGateNode = document.getElementById("authGate");

const searchBtn = document.getElementById("searchBtn");
const exportBtn = document.getElementById("exportBtn");
const imagesStatusNode = document.getElementById("imagesStatus");
const imageResults = document.getElementById("imageResults");
const formatDialog = document.getElementById("formatDialog");
const dialogFormat = document.getElementById("dialogFormat");
const confirmExportBtn = document.getElementById("confirmExportBtn");

const ACTIVE_USER_KEY = "mh_active_user_email";
const EXCEL_DATA_START_ROW_INDEX = 4;
const IMAGE_COLUMN_NAME = "изображение";

let currentRows = [];
let currentHeaders = [];
let currentMatches = [];
let currentStats = { total: 0, unique: 0, duplicates: 0 };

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
  } catch (error) {
    setStatus("Не удалось загрузить таблицу. Проверьте доступность документа.", "error");
  }
});

searchBtn.addEventListener("click", () => {
  if (!requireAuth()) return;
  if (!currentRows.length) {
    setImagesStatus("Сначала загрузите данные", "error");
    return;
  }

  if (!findImageColumn(currentHeaders)) {
    setImagesStatus('В таблице не найден столбец "Изображение"', "error");
    imageResults.innerHTML = '<p class="sub">Добавьте столбец "Изображение" и повторите поиск.</p>';
    return;
  }

  const result = extractImageMatches(currentRows, currentHeaders);
  currentMatches = result.items;
  currentStats = result.stats;
  renderMatches(currentMatches);

  if (!currentMatches.length) {
    setImagesStatus("Изображения не найдены", "error");
  } else {
    setImagesStatus(
      `Найдено всего: ${currentStats.total} · Уникальных: ${currentStats.unique} · Дублей: ${currentStats.duplicates}`,
      "ok"
    );
  }
});

exportBtn.addEventListener("click", () => {
  if (!requireAuth()) return;
  if (!currentMatches.length) {
    setImagesStatus("Сначала выполните поиск", "error");
    return;
  }
  formatDialog.showModal();
});

confirmExportBtn.addEventListener("click", () => {
  const selected = dialogFormat.value;
  formatDialog.close();
  askFormatAndDownloadImages(currentMatches, selected);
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
  searchBtn.disabled = isLocked;
  exportBtn.disabled = isLocked;
  confirmExportBtn.disabled = isLocked;
  dialogFormat.disabled = isLocked;
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function setImagesStatus(text, state) {
  imagesStatusNode.textContent = text;
  imagesStatusNode.className = `status status--${state}`;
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
  currentMatches = [];
  currentStats = { total: 0, unique: 0, duplicates: 0 };

  drawColumns(headers);
  drawTable(rows, headers);
  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
  setImagesStatus("Можно запускать поиск изображений", "idle");
  imageResults.innerHTML = '<p class="sub">Нажмите "Найти изображения".</p>';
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

function extractImageMatches(rows, headers) {
  const imageColumn = findImageColumn(headers);
  if (!imageColumn) {
    return { items: [], stats: { total: 0, unique: 0, duplicates: 0 } };
  }

  const items = [];
  const seenCounts = new Map();

  rows.forEach((row) => {
    const value = String(row[imageColumn] ?? "").trim();
    if (!value) return;

    const nextCount = (seenCounts.get(value) || 0) + 1;
    seenCounts.set(value, nextCount);

    items.push({
      imageValue: value,
      isDuplicate: nextCount > 1,
    });
  });

  const total = items.length;
  const unique = seenCounts.size;
  const duplicates = total - unique;

  return {
    items,
    stats: { total, unique, duplicates },
  };
}

function renderMatches(items) {
  if (!items.length) {
    imageResults.innerHTML = '<p class="sub">Ничего не найдено.</p>';
    return;
  }

  imageResults.innerHTML = items
    .map((item) => {
      const value = escapeHtml(item.imageValue);
      const isUrl = /^https?:\/\//i.test(item.imageValue);
      const preview = isUrl
        ? `<img class="image-preview" src="${value}" alt="creative" loading="lazy" />`
        : `<div class="image-preview"></div>`;
      const valueNode = isUrl
        ? `<a class="image-link" href="${value}" target="_blank" rel="noopener noreferrer">${value}</a>`
        : `<span class="image-link">${value}</span>`;
      const badgeClass = item.isDuplicate ? "image-badge image-badge--dup" : "image-badge image-badge--uniq";
      const badgeText = item.isDuplicate ? "Дубль" : "Уникально";

      return `
        <article class="image-item">
          ${preview}
          <div class="image-meta">
            ${valueNode}
          </div>
          <div class="${badgeClass}">${badgeText}</div>
        </article>
      `;
    })
    .join("");
}


async function askFormatAndDownloadImages(items, selectedFormat) {
  const format = String(selectedFormat || "").trim().toLowerCase();
  if (format !== "png" && format !== "jpg") {
    setImagesStatus("Неверный формат. Используйте png или jpg", "error");
    return;
  }

  const normalizedFormat = format;
  setImagesStatus("Подготавливаю изображения к скачиванию...", "idle");

  let successCount = 0;
  let failCount = 0;
  const zip = new JSZip();

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const imageUrl = String(item.imageValue || "").trim();
    if (!/^https?:\/\//i.test(imageUrl)) {
      failCount += 1;
      continue;
    }

    try {
      const response = await fetch(imageUrl, { mode: "cors" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const converted = await convertBlobFormat(blob, normalizedFormat);
      const filename = `image_${String(index + 1).padStart(3, "0")}.${normalizedFormat}`;
      zip.file(filename, converted);
      successCount += 1;
    } catch {
      failCount += 1;
    }
  }

  if (!successCount) {
    setImagesStatus(
      "Не удалось скачать изображения. Вероятно, источник блокирует CORS.",
      "error"
    );
    return;
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  downloadBlob(`images_export_${normalizedFormat}.zip`, zipBlob);

  const suffix = failCount ? ` · Ошибок: ${failCount}` : "";
  setImagesStatus(
    `Скачано файлов: ${successCount}${suffix} (архив ZIP)`,
    failCount ? "error" : "ok"
  );
}

function convertBlobFormat(blob, format) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();

    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("NoCanvasContext");
        ctx.drawImage(image, 0, 0);
        const mimeType = format === "jpg" ? "image/jpeg" : "image/png";

        canvas.toBlob((resultBlob) => {
          URL.revokeObjectURL(objectUrl);
          if (!resultBlob) {
            reject(new Error("BlobConvertFailed"));
            return;
          }
          resolve(resultBlob);
        }, mimeType, 0.92);
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        reject(error);
      }
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("ImageLoadFailed"));
    };

    image.src = objectUrl;
  });
}

function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function findImageColumn(headers) {
  return (
    headers.find((header) => String(header).trim().toLowerCase() === IMAGE_COLUMN_NAME) ||
    null
  );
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

        const withImageColumn = extractedBySheet.find(
          (rows) => rows.length && findImageColumn(Object.keys(rows[0] || {}))
        );
        const best = withImageColumn || extractedBySheet.find((rows) => rows.length) || [];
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

  const headers = usedIndexes.map((idx, out) => String(headerRow[idx] ?? "").trim() || `column_${out + 1}`);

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
    const normalized = row.map((cell) => String(cell ?? "").trim().toLowerCase());
    const filled = normalized.filter(Boolean).length;
    if (filled < 2) return;

    const hasImageHeader = normalized.some((cell) => cell === IMAGE_COLUMN_NAME);
    const emptyLike = normalized.filter((cell) => cell.startsWith("__empty")).length;
    const score = (hasImageHeader ? 100 : 0) + filled - emptyLike * 2;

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
