const ALARM_NAME = "daily-fetch";
const COLORS = {
  normal:  "#27ae60",
  loading: "#999999",
  logout:  "#999999",
  parse:   "#e67e22",
  error:   "#e74c3c",
  setup:   "#f39c12",
};

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1440 });
  fetchBookCount();
});

chrome.runtime.onStartup.addListener(() => {
  fetchBookCount();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    fetchBookCount();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "fetch") {
    fetchBookCount().then(() => sendResponse({ done: true }));
    return true; // keep channel open for async response
  }
});

async function fetchBookCount() {
  const { userId } = await chrome.storage.local.get("userId");
  if (!userId) {
    setBadge("設定", COLORS.setup);
    return;
  }

  setBadge("…", COLORS.loading);

  try {
    const res = await fetch(`https://bookmeter.com/users/${userId}/data`, {
      credentials: "include",
    });

    const html = await res.text();
    const count = parseBookCount(html);

    if (res.url.includes("/login")) {
      await chrome.storage.local.set({ loggedIn: false });
      setBadge("－", COLORS.logout);
      return;
    }

    if (count === null) {
      setBadge("?", COLORS.parse);
      return;
    }

    const updatedAt = new Date().toISOString();
    await chrome.storage.local.set({ bookCount: count, updatedAt, loggedIn: true });
    setBadge(String(count), COLORS.normal);
  } catch {
    setBadge("!", COLORS.error);
  }
}

// Service Worker では DOMParser が使えないため、正規表現で HTML を解析する
function parseBookCount(html) {
  // 読書メーターの /data ページ: 「今年読んだ本」の冊数を取得する
  // 複数のパターンを試して最初にマッチしたものを使う
  const patterns = [
    // データページのカード形式（.yearly-book-num / .data__count）
    /class="[^"]*\byearly-book-num\b[^"]*"[^>]*>\s*(\d+)/,
    /class="[^"]*\bdata__count\b[^"]*"[^>]*>\s*(\d+)/,
    // data-count 属性を持つ要素
    /<[^>]*\sdata-count\b[^>]*>\s*(\d+)/,
  ];

  for (const re of patterns) {
    const match = html.match(re);
    if (match) return parseInt(match[1], 10);
  }

  // フォールバック: タグを除いたテキストから「今年」「冊」を含む部分を探す
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]+>/g, " ");
  const match = text.match(/今年[^\d]*(\d+)\s*冊/);
  if (match) return parseInt(match[1], 10);

  return null;
}
