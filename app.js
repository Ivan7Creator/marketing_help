const fileInput = document.getElementById("fileInput");
const sheetUrlInput = document.getElementById("sheetUrl");
const loadSheetBtn = document.getElementById("loadSheetBtn");
const statusNode = document.getElementById("status");
const rowsInfo = document.getElementById("rowsInfo");
const columnsInfo = document.getElementById("columnsInfo");
const tableHead = document.querySelector("#previewTable thead");
const tableBody = document.querySelector("#previewTable tbody");
const inputCard = document.querySelector(".input-card");

const registerForm = document.getElementById("registerForm");
const loginForm = document.getElementById("loginForm");
const authCard = document.getElementById("authCard");
const authStatusNode = document.getElementById("authStatus");
const userMenuBtn = document.getElementById("userMenuBtn");
const userPanel = document.getElementById("userPanel");
const cabinetGreeting = document.getElementById("cabinetGreeting");
const cabinetEmail = document.getElementById("cabinetEmail");
const cabinetLastLogin = document.getElementById("cabinetLastLogin");
const cabinetSourcesCount = document.getElementById("cabinetSourcesCount");
const historyList = document.getElementById("historyList");
const logoutBtn = document.getElementById("logoutBtn");

const USERS_KEY = "mh_users";
const ACTIVE_USER_KEY = "mh_active_user_email";

const metricMap = {
  spend: ["расход", "cost", "spend", "бюджет"],
  clicks: ["клики", "clicks", "click"],
  impressions: ["показы", "impressions", "impr", "shows"],
  conversions: ["конверсии", "конверсия", "conversions", "conversion", "leads", "lead"],
  revenue: ["выручка", "revenue", "income", "доход"],
};

const metricOrder = [
  "spend",
  "clicks",
  "impressions",
  "ctr",
  "cpc",
  "conversions",
  "cpa",
  "revenue",
  "roas",
];
const allMetricAliases = Object.values(metricMap)
  .flat()
  .map((alias) => alias.toLowerCase());
const EXCEL_DATA_START_ROW_INDEX = 4;

registerForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const name = document.getElementById("registerName").value.trim();
  const email = document.getElementById("registerEmail").value.trim().toLowerCase();
  const password = document.getElementById("registerPassword").value;

  if (!name || !email || password.length < 6) {
    setAuthStatus("Проверьте имя, email и пароль (минимум 6 символов)", "error");
    return;
  }

  const users = getUsers();
  if (users.some((user) => user.email === email)) {
    setAuthStatus("Пользователь с таким email уже существует", "error");
    return;
  }

  const now = new Date().toISOString();
  users.push({
    name,
    email,
    password,
    lastLogin: now,
    history: [],
  });

  saveUsers(users);
  setActiveUserEmail(email);
  registerForm.reset();
  setAuthStatus("Аккаунт создан. Вы авторизованы", "ok");
  renderAuthUI();
});

loginForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;

  const users = getUsers();
  const user = users.find((item) => item.email === email && item.password === password);

  if (!user) {
    setAuthStatus("Неверный email или пароль", "error");
    return;
  }

  user.lastLogin = new Date().toISOString();
  saveUsers(users);
  setActiveUserEmail(email);
  loginForm.reset();
  setAuthStatus("Вход выполнен", "ok");
  renderAuthUI();
});

logoutBtn.addEventListener("click", () => {
  localStorage.removeItem(ACTIVE_USER_KEY);
  hideUserPanel();
  renderAuthUI();
  setAuthStatus("Вы вышли из аккаунта", "idle");
});

userMenuBtn.addEventListener("click", () => {
  if (userPanel.hidden) {
    userPanel.hidden = false;
    userMenuBtn.setAttribute("aria-expanded", "true");
  } else {
    hideUserPanel();
  }
});

document.addEventListener("click", (event) => {
  if (userPanel.hidden) return;

  const clickedInsidePanel = userPanel.contains(event.target);
  const clickedButton = userMenuBtn.contains(event.target);
  if (!clickedInsidePanel && !clickedButton) {
    hideUserPanel();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideUserPanel();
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
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const csv = await response.text();
    const rows = parseCsv(csv);
    hydrateFromRows(rows, "Google Sheets");
  } catch (error) {
    setStatus(
      "Не удалось загрузить таблицу. Убедитесь, что документ открыт по ссылке.",
      "error"
    );
    console.error(error);
  }
});

renderAuthUI();

function requireAuth() {
  if (getActiveUser()) return true;
  setStatus("Сначала войдите в личный кабинет", "error");
  return false;
}

function renderAuthUI() {
  const user = getActiveUser();
  const isLoggedIn = Boolean(user);

  fileInput.disabled = !isLoggedIn;
  sheetUrlInput.disabled = !isLoggedIn;
  loadSheetBtn.disabled = !isLoggedIn;
  inputCard.classList.toggle("locked", !isLoggedIn);

  authCard.hidden = isLoggedIn;
  userMenuBtn.hidden = !isLoggedIn;
  userMenuBtn.setAttribute("aria-expanded", "false");
  if (!isLoggedIn) {
    hideUserPanel();
  }

  if (!isLoggedIn) {
    cabinetGreeting.textContent = "Войдите, чтобы открывать проекты и загружать отчеты.";
    cabinetEmail.textContent = "-";
    cabinetLastLogin.textContent = "-";
    cabinetSourcesCount.textContent = "0";
    historyList.innerHTML = "<li>История пока пуста</li>";
    setStatus("Для загрузки данных требуется авторизация", "idle");
    return;
  }

  cabinetGreeting.textContent = `${user.name}, вы в личном кабинете.`;
  cabinetEmail.textContent = user.email;
  cabinetLastLogin.textContent = formatDateTime(user.lastLogin);
  cabinetSourcesCount.textContent = String(user.history.length);

  if (!user.history.length) {
    historyList.innerHTML = "<li>Вы еще не загружали источники</li>";
  } else {
    historyList.innerHTML = user.history
      .slice(-5)
      .reverse()
      .map(
        (item) =>
          `<li>${item.source} · ${item.rows} строк · ${formatDateTime(item.at)}</li>`
      )
      .join("");
  }

  setStatus("Готово к загрузке данных", "idle");
}

function recordSourceUsage(sourceName, rowsCount) {
  const email = localStorage.getItem(ACTIVE_USER_KEY);
  if (!email) return;

  const users = getUsers();
  const user = users.find((item) => item.email === email);
  if (!user) return;

  if (!Array.isArray(user.history)) {
    user.history = [];
  }

  user.history.push({
    source: sourceName,
    rows: rowsCount,
    at: new Date().toISOString(),
  });

  saveUsers(users);
}

function hideUserPanel() {
  userPanel.hidden = true;
  userMenuBtn.setAttribute("aria-expanded", "false");
}

function getUsers() {
  try {
    const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function setActiveUserEmail(email) {
  localStorage.setItem(ACTIVE_USER_KEY, email);
}

function getActiveUser() {
  const email = localStorage.getItem(ACTIVE_USER_KEY);
  if (!email) return null;
  return getUsers().find((item) => item.email === email) || null;
}

function setAuthStatus(text, state) {
  authStatusNode.textContent = text;
  authStatusNode.className = `status status--${state}`;
}

function formatDateTime(iso) {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function setStatus(text, state) {
  statusNode.textContent = text;
  statusNode.className = `status status--${state}`;
}

function hydrateFromRows(rows, sourceName) {
  if (!rows.length) {
    setStatus("Файл пустой или в нем нет строк", "error");
    return;
  }

  const headers = Object.keys(rows[0] || {});
  if (!headers.length) {
    setStatus("Не удалось определить заголовки столбцов", "error");
    return;
  }

  drawColumns(headers);
  drawTable(rows, headers);
  updateMetrics(rows, headers);
  recordSourceUsage(sourceName, rows.length);
  renderAuthUI();

  rowsInfo.textContent = `${rows.length} строк`;
  setStatus(`Данные загружены (${sourceName})`, "ok");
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

  const headRow = document.createElement("tr");
  headers.forEach((header) => {
    const th = document.createElement("th");
    th.textContent = header;
    headRow.appendChild(th);
  });
  tableHead.appendChild(headRow);

  rows.slice(0, 25).forEach((row) => {
    const tr = document.createElement("tr");
    headers.forEach((header) => {
      const td = document.createElement("td");
      td.textContent = row[header] ?? "";
      tr.appendChild(td);
    });
    tableBody.appendChild(tr);
  });
}

function updateMetrics(rows, headers) {
  const keys = {};

  Object.entries(metricMap).forEach(([metric, aliases]) => {
    keys[metric] = findHeaderByAliases(headers, aliases);
  });

  const totals = {
    spend: sumBy(rows, keys.spend),
    clicks: sumBy(rows, keys.clicks),
    impressions: sumBy(rows, keys.impressions),
    conversions: sumBy(rows, keys.conversions),
    revenue: sumBy(rows, keys.revenue),
  };

  const calculated = {
    spend: formatNum(totals.spend),
    clicks: formatNum(totals.clicks, false),
    impressions: formatNum(totals.impressions, false),
    ctr: formatPercent(safeDivide(totals.clicks, totals.impressions)),
    cpc: formatNum(safeDivide(totals.spend, totals.clicks)),
    conversions: formatNum(totals.conversions, false),
    cpa: formatNum(safeDivide(totals.spend, totals.conversions)),
    revenue: formatNum(totals.revenue),
    roas: formatRatio(safeDivide(totals.revenue, totals.spend)),
  };

  const cards = document.querySelectorAll("#metrics .metric p");
  metricOrder.forEach((metric, index) => {
    cards[index].textContent = calculated[metric] ?? "-";
  });
}

function findHeaderByAliases(headers, aliases) {
  const lowered = headers.map((header) => header.toLowerCase().trim());

  for (const alias of aliases) {
    const idx = lowered.findIndex((header) => header.includes(alias));
    if (idx >= 0) return headers[idx];
  }

  return null;
}

function sumBy(rows, key) {
  if (!key) return 0;

  return rows.reduce((total, row) => total + parseNumberish(row[key]), 0);
}

function parseNumberish(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return 0;
  const normalized = value.replace(/\s/g, "").replace(",", ".");
  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
}

function formatNum(value, currency = true) {
  if (!Number.isFinite(value) || value <= 0) return "-";

  return new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: value > 1000 ? 0 : 2,
    style: currency ? "currency" : "decimal",
    currency: "RUB",
  }).format(value);
}

function formatPercent(value) {
  if (!Number.isFinite(value) || value <= 0) return "-";
  return `${(value * 100).toFixed(2)}%`;
}

function formatRatio(value) {
  if (!Number.isFinite(value) || value <= 0) return "-";
  return `${value.toFixed(2)}x`;
}

function safeDivide(numerator, denominator) {
  if (!denominator) return 0;
  return numerator / denominator;
}

function readFileRows(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));

    reader.onload = (event) => {
      try {
        const isCsv = file.name.toLowerCase().endsWith(".csv");
        if (isCsv) {
          const text = event.target?.result;
          resolve(parseCsv(text));
          return;
        }

        const data = new Uint8Array(event.target?.result);
        const workbook = XLSX.read(data, { type: "array" });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const matrix = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: "" });
        const json = extractRowsFromMatrix(matrix);
        resolve(json);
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
  const columnIndexes = getUsedColumnIndexes(headerRow, dataRows);
  const headers = buildHeaders(headerRow, columnIndexes);

  return dataRows
    .filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""))
    .map((row) =>
      headers.reduce((acc, header, idx) => {
        const sourceIndex = columnIndexes[idx];
        acc[header] = row[sourceIndex] ?? "";
        return acc;
      }, {})
    );
}

function getUsedColumnIndexes(headerRow, dataRows) {
  const maxLen = Math.max(
    headerRow.length,
    ...dataRows.map((row) => row.length),
    0
  );
  const indexes = [];

  for (let col = 0; col < maxLen; col += 1) {
    const headerCell = String(headerRow[col] ?? "").trim();
    const headerIsValid = Boolean(
      headerCell && !headerCell.toLowerCase().startsWith("__empty")
    );
    const hasData = dataRows.some((row) => String(row[col] ?? "").trim() !== "");

    if (headerIsValid || hasData) {
      indexes.push(col);
    }
  }

  return indexes;
}

function findHeaderRowIndex(rows) {
  let bestIndex = 0;
  let bestScore = -1;

  rows.forEach((row, index) => {
    const normalized = row.map((cell) => cell.toLowerCase());
    const filled = normalized.filter(Boolean);
    if (filled.length < 2) return;

    const metricHits = normalized.reduce((sum, cell) => {
      return sum + Number(allMetricAliases.some((alias) => cell.includes(alias)));
    }, 0);

    const emptyLikeHits = normalized.reduce((sum, cell) => {
      return sum + Number(cell.startsWith("__empty"));
    }, 0);

    const score = metricHits * 10 + filled.length - emptyLikeHits * 2;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  return bestIndex;
}

function buildHeaders(row, indexes) {
  const used = new Set();

  return indexes.map((sourceIndex, outputIndex) => {
    let name = String(row[sourceIndex] ?? "").trim();
    if (!name || name.toLowerCase().startsWith("__empty")) {
      name = `column_${outputIndex + 1}`;
    }

    let candidate = name;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${name}_${suffix}`;
      suffix += 1;
    }

    used.add(candidate);
    return candidate;
  });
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
  if (!idMatch) {
    throw new Error("Invalid Google Sheets URL");
  }

  const sheetId = idMatch[1];
  const gidMatch = url.match(/[?&]gid=(\d+)/);
  const gid = gidMatch ? gidMatch[1] : "0";

  return `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
}
