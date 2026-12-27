const providers = { OpenAI: "openai", Anthropic: "anthropic", Google: "google", xAI: "x-ai" };

// Only map alternate names when they identify the same release.
const aliases = {
  "Gemini 3 Flash": "gemini-3-flash-preview",
  "Gemini 3.1 Pro": "gemini-3.1-pro-preview",
  "Gemma 4 26B": "gemma-4-26b-a4b-it",
  "Gemma 4 31B": "gemma-4-31b-it",
  "Gemma 3 4B": "gemma-3-4b-it",
  "Gemma 3 12B": "gemma-3-12b-it",
  "Gemma 3 27B": "gemma-3-27b-it",
  "Gemma 2 27B": "gemma-2-27b-it",
  "GPT-5.2 Instant": "gpt-5.2-chat",
  "GPT-5.2 Thinking": "gpt-5.2",
  "GPT-5.1 Thinking": "gpt-5.1",
  "Nano Banana": "gemini-2.5-flash-image",
  "Nano Banana 2": "gemini-3.1-flash-image",
  "Nano Banana 2 Lite": "gemini-3.1-flash-lite-image",
  "Nano Banana Pro": "gemini-3-pro-image",
};

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 5,
});

function perMillion(value) {
  if (value == null || String(value).trim() === "") return "—";
  const amount = Number(value) * 1_000_000;
  return Number.isFinite(amount) && amount >= 0 ? dollars.format(amount) : "—";
}

document.querySelector("main").classList.add("with-prices");

async function loadPrices() {
  try {
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      signal: AbortSignal.timeout(10000),
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error("Pricing unavailable");
    const { data } = await response.json();
    const prices = new Map(data.map(model => [model.id, model.pricing]));
    const links = document.querySelectorAll("li a");
    for (const link of links) {
      const name = link.querySelector("strong").textContent;
      const lab = link.querySelector("[data-lab]").dataset.lab;
      const slug = aliases[name] ?? name.toLowerCase().replaceAll(" ", "-");
      const entry = prices.get(providers[lab] + "/" + slug);
      // Request-only models such as Lyria report zeroes for both token rates.
      const price = entry?.request > 0 && entry.prompt === "0" && entry.completion === "0"
        ? undefined : entry;
      const rates = document.createElement("small");
      rates.className = "rates";
      rates.title = "Base prices in USD per million tokens";
      for (const [label, value] of [
        ["Input", price?.prompt],
        ["Cached", price?.input_cache_read],
        ["Output", price?.completion],
      ]) {
        const cell = document.createElement("b");
        cell.dataset.label = label;
        cell.textContent = perMillion(value);
        cell.setAttribute("aria-label", label + " " + cell.textContent + " per million tokens");
        rates.append(cell);
      }
      if (!price) rates.classList.add("missing");
      link.append(rates);
    }
  } catch {
    // Keep the original release list usable when the catalog is offline.
    document.querySelector("main").classList.remove("with-prices");
  }
}

loadPrices();
