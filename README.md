# Super Mais Aplicativo — OpenAI GPT-6 Luna

O site publicado no GitHub Pages envia a imagem ao Cloudflare Worker pela rota `/analyze`. O Worker chama a API da OpenAI usando `gpt-6-luna`, que aceita imagens e texto e devolve a análise em JSON. O endereço configurado em `api-config.js` permanece igual.

## Atualizar o Worker

1. Copie `worker/src/index.js` e `worker/wrangler.toml` desta pasta para os mesmos caminhos no seu projeto local.
2. No `worker/wrangler.toml`, preserve o seu valor real de `FRONTEND_ORIGIN` (origem exata do GitHub Pages, sem caminho, por exemplo `https://seu-usuario.github.io`). O modelo deve estar assim:

   ```toml
   OPENAI_MODEL = "gpt-6-luna"
   ```

   Não coloque a chave da API no TOML, no código do site ou no GitHub.

## Guardar a chave com segurança no Cloudflare

Crie uma API key no painel da OpenAI e, no PowerShell, abra a pasta `worker` do projeto. Exemplo:

```powershell
cd "C:\Users\m\Desktop\PROJETO_MERCADO_VISAO_IA\worker"
```

Cadastre a chave como Secret:

```powershell
npx wrangler secret put OPENAI_API_KEY
```

Cole a chave quando o terminal solicitar. Ela não aparecerá enquanto você digita. Não a envie no chat nem a salve em arquivo do repositório.

Se ainda houver secrets de outros provedores (por exemplo `GROQ_API_KEY` ou `GEMINI_API_KEY`), o Worker atualizado não os usa. Você pode removê-los no painel Cloudflare em **Workers & Pages → mercado-visao-ai → Settings → Variables and Secrets**, depois de confirmar que a integração OpenAI está funcionando.

## Publicar e testar

Na pasta `worker`, execute:

```powershell
npx wrangler deploy
```

O endpoint continua sendo o mesmo (`https://mercado-visao-ai.mercadovisao.workers.dev/analyze`, se esse for o endereço atual). Não é necessário mudar `api-config.js` nem republicar o site do GitHub Pages apenas por trocar o provedor. Abra o site, permita o uso da câmera, capture uma imagem, marque o consentimento e toque em **Analisar foto com IA**.

## Custos e limites

GPT-6 Luna é cobrado por uso da API; a assinatura ChatGPT Plus não cobre esse consumo. Consulte o painel **Billing** e **Usage limits** da organização OpenAI usada pela chave. No painel visto anteriormente, o recarregamento automático estava ligado; em **Manage auto-reload**, desligue-o se não quiser recargas automáticas. Defina também um limite de gastos compatível com seu orçamento. O preço pode mudar; consulte a [página oficial do modelo e preços](https://developers.openai.com/api/docs/models/gpt-6-luna).

As análises visuais são estimativas. Confira quantidade e validade manualmente e não use a avaliação de imagem como garantia de segurança alimentar.
