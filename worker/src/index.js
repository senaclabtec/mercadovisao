const ALLOWED_MODES = new Set(["quantity", "expiry", "condition", "calories"]);
const MAX_IMAGE_BASE64_CHARS = 7_000_000;

function json(body, status, origin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function promptFor(mode, input) {
  const common = "Analise somente o que estiver visível na imagem. Nunca invente dados. Se a imagem estiver borrada, incompleta ou ambígua, retorne status unclear e explique. Responda em português brasileiro e em JSON válido, sem Markdown.";
  const prompts = {
    quantity: `${common} Identifique alimentos/produtos e conte apenas unidades separadas que estejam claramente visíveis. Não conte produtos escondidos nem suponha quantidade pelo tamanho da caixa. Formato: {"items":[{"name":"string","visible_count":0}],"total_visible_count":0,"confidence":"baixa|média|alta","uncertainty_note":"string"}. Se não der para contar, use total_visible_count null.`,
    expiry: `${common} Leia somente uma data de validade claramente indicada como validade/expiração (não confunda fabricação, lote ou embalagem). A data de hoje, no fuso do usuário, é ${input.today || "desconhecida"}. Compare a data com hoje. Use status within se válida hoje ou no futuro, expired se anterior a hoje, unclear se não tiver certeza. Data opcional digitada pelo operador para conferir: ${JSON.stringify(input.operator_date || "")}. Formato: {"product_name":"string","printed_date":"texto exatamente lido ou vazio","expiry_date_iso":"YYYY-MM-DD ou vazio","status":"within|expired|unclear","confidence":"baixa|média|alta","notes":"string"}.`,
    condition: `${common} Procure sinais visuais de embalagem amassada, rasgada/aberta ou estufada. Não conclua segurança alimentar nem condição interna. Use status ok somente quando a embalagem estiver claramente visível e sem dano aparente; damaged se houver dano evidente; unclear em qualquer dúvida. Formato: {"product_name":"string","status":"ok|damaged|unclear","observations":["string"],"confidence":"baixa|média|alta","notes":"string"}.`,
    calories: `${common} Identifique o alimento e sua categoria entre Frutas, Verduras, Legumes, Carnes ou Processados. Estime calorias por 100 g para o alimento visível. Não use a foto para afirmar peso/porção. Dados informados pelo operador: nome=${JSON.stringify(input.product_name || "")}; categoria=${JSON.stringify(input.category || "")}; porção_g=${Number(input.portion_grams) || 100}. Se não identificar, deixe calories_per_100g null e confidence baixa. Formato: {"product_name":"string","category":"Frutas|Verduras|Legumes|Carnes|Processados|não identificado","calories_per_100g":0,"confidence":"baixa|média|alta","notes":"string"}.`,
  };
  return prompts[mode];
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowedOrigin = (env.FRONTEND_ORIGIN || "").replace(/\/$/, "");
    const requestUrl = new URL(request.url);

    if (!allowedOrigin || origin !== allowedOrigin) {
      return json({ error: "Origem não autorizada. Configure FRONTEND_ORIGIN com a origem exata do GitHub Pages." }, 403);
    }
    if (requestUrl.pathname !== "/analyze") return json({ error: "Rota não encontrada." }, 404, origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    }});
    if (request.method !== "POST") return json({ error: "Use POST para analisar uma foto." }, 405, origin);
    if (!env.OPENAI_API_KEY) return json({ error: "O Worker ainda não tem a secret OPENAI_API_KEY configurada." }, 503, origin);

    let input;
    try { input = await request.json(); }
    catch { return json({ error: "O corpo da solicitação não é um JSON válido." }, 400, origin); }
    if (!ALLOWED_MODES.has(input.mode)) return json({ error: "Modo de análise inválido." }, 400, origin);
    if (typeof input.image !== "string") return json({ error: "Envie uma imagem para análise." }, 400, origin);
    const match = input.image.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) return json({ error: "Formato de imagem inválido. Use JPEG, PNG ou WebP." }, 400, origin);
    const base64 = match[2].replace(/\s/g, "");
    if (base64.length > MAX_IMAGE_BASE64_CHARS) return json({ error: "Imagem muito grande. Escolha uma foto menor." }, 413, origin);

    const model = env.OPENAI_MODEL || "gpt-6-luna";
    let upstream;
    try {
      upstream = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model,
          input: [{ role: "user", content: [
            { type: "input_text", text: promptFor(input.mode, input) },
            { type: "input_image", image_url: input.image, detail: "auto" },
          ] }],
          text: { format: { type: "json_object" } },
          max_output_tokens: 700,
        }),
      });
    } catch {
      return json({ error: "Não foi possível conectar ao serviço de IA." }, 502, origin);
    }

    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const status = upstream.status === 429 ? 429 : 502;
      const apiMessage = payload.error?.message || "";
      const error = upstream.status === 429
        ? "Limite ou saldo da API OpenAI atingido. Confira Billing e Usage no painel da OpenAI."
        : upstream.status === 401
          ? "A chave OPENAI_API_KEY foi recusada. Confira o Secret no Cloudflare."
          : `A API OpenAI recusou a solicitação. Confira a chave, o modelo e os créditos.${apiMessage ? ` Detalhe: ${apiMessage.slice(0, 180)}` : ""}`;
      return json({ error }, status, origin);
    }
    const text = payload.output_text || payload.output
      ?.flatMap(item => item.content || [])
      .filter(part => part.type === "output_text")
      .map(part => part.text || "")
      .join("") || "";
    try {
      const analysis = JSON.parse(text);
      return json({ analysis, model }, 200, origin);
    } catch {
      return json({ error: "A IA não retornou uma análise estruturada. Tente uma foto mais nítida." }, 502, origin);
    }
  },
};
