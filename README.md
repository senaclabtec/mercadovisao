# Mercado Visão: site estático + análise por IA

Esta pasta contém a versão do site para GitHub Pages e o código do serviço de IA para Cloudflare Workers:

- Site: `index.html`, `styles.css`, `app.js`, `api-config.js`.
- Serviço intermediário: `worker/src/index.js`, `worker/wrangler.toml`.

O app tira ou recebe uma foto, reduz a imagem no navegador e só a envia depois que a pessoa marca o consentimento e toca 
em **Analisar foto com IA**. A análise é feita pelo Gemini. O vídeo ao vivo não é transmitido continuamente.

## Publicar o serviço de IA (Cloudflare Worker)

1. Crie uma chave da Gemini API no [Google AI Studio](https://aistudio.google.com/app/apikey). Não a coloque em `app.js`, `api-config.js`, 
no repositório ou no GitHub.
2. Crie uma conta Cloudflare e instale Node.js se ainda não estiver instalado.
3. Edite `worker/wrangler.toml`: troque `https://SEU-USUARIO.github.io` pela **origem** que o site usará. Para o GitHub Pages de projeto, 
use `https://SEU-USUARIO.github.io` (sem `/nome-do-repositorio`). Se usar domínio próprio, coloque a origem desse domínio, como `https://estoque.exemplo.com`.
4. No terminal, a partir desta pasta, execute:

   ```powershell
   cd worker
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler deploy
   ```

   O comando `secret put` pedirá a chave de forma interativa e a guardará como segredo do Worker. O endpoint resultante será parecido 
   com `https://mercado-visao-ai.seu-subdominio.workers.dev/analyze`.
5. Volte à pasta principal e cole o endpoint completo em `api-config.js`:

   ```js
   window.MERCADO_VISAO_API_URL = "https://mercado-visao-ai.seu-subdominio.workers.dev/analyze";
   ```

## Publicar no GitHub Pages

1. Crie um repositório no GitHub e coloque nele o conteúdo desta pasta (incluindo `index.html` na raiz do repositório).
2. No repositório, abra **Settings → Pages** e selecione **Deploy from a branch**, branch `main` e pasta `/ (root)`.
3. Aguarde o GitHub publicar e abra a URL indicada. O HTTPS é necessário para a câmera; o GitHub Pages fornece HTTPS.
4. Confirme que o `FRONTEND_ORIGIN` em `worker/wrangler.toml` é exatamente a origem exibida no endereço do site. Se alterar esse valor depois, 
rode `npx wrangler deploy` de novo.

## O que cada análise retorna

- **Quantidade:** estima as unidades separadas e visíveis; não conta com segurança unidades escondidas ou sobrepostas.
- **Validade:** tenta ler uma data de validade na foto e comparar com a data de hoje. Pode confundir validade com fabricação/lote.
- **Estado:** descreve possíveis danos visíveis; não determina se o produto está próprio para consumo.
- **Calorias:** classifica o alimento e gera uma estimativa por 100 g. Não substitui rótulo nem base nutricional.

A IA pode errar. Use o resultado como apoio e confirme fisicamente antes de tomar decisões de estoque.

## Privacidade, limites e segurança

Ao consentir e analisar, a foto sai do dispositivo, passa pelo Worker e é enviada à API do Gemini. A conta gratuita do Gemini tem limites que podem mudar; 
o Google informa que dados enviados no nível gratuito podem ser usados para melhorar seus produtos. 
Consulte [preços e uso de dados da Gemini API](https://ai.google.dev/gemini-api/docs/pricing). 
Não envie informações pessoais ou imagens confidenciais nesse nível. Se precisar de outra configuração de uso de dados, 
revise as condições do nível pago antes de habilitá-lo.

A chave fica no segredo do Cloudflare Worker; o código do site contém apenas a URL pública do Worker. O endpoint é público e o 
CORS limita origens de navegador, mas CORS não autentica visitantes nem impede chamadas diretas por scripts. Para um site público com uso amplo, 
configure controles de abuso/limite de chamadas no Cloudflare e limites de uso no projeto Gemini. O plano gratuito do Workers informa até 100 mil 
requisições diárias, mas isso não amplia a cota gratuita do Gemini nem garante disponibilidade do modelo.

Documentação: [Gemini: compreensão de imagens](https://ai.google.dev/gemini-api/docs/image-understanding), 
[Cloudflare: secrets](https://developers.cloudflare.com/workers/configuration/secrets/), 
[Cloudflare: limites dos Workers](https://developers.cloudflare.com/workers/platform/limits/).
