(() => {
  const $ = (s) => document.querySelector(s);
  const video = $('#camera'), canvas = $('#capture-canvas'), preview = $('#photo-preview');
  const startBtn = $('#start-camera'), captureBtn = $('#capture-photo'), switchBtn = $('#switch-camera');
  const status = $('#camera-status'), placeholder = $('#camera-placeholder'), liveBadge = $('#live-badge');
  const photoInput = $('#photo-input');
  const scanner = $('#scanner');
  let mode = 'quantity', stream = null, devices = [], cameraIndex = 0, detector = null, scanFrame = 0, lastCode = '', lastCodeAt = 0, barcodeCount = 0, photoReady = false, photoDataUrl = null;
  const apiUrl = (window.MERCADO_VISAO_API_URL || '').trim();

  const config = {
    quantity: {title:'Quantidade Produto', desc:'Aponte para os códigos de barras. O contador registra leituras únicas recentes; confirme a quantidade física, pois itens sem código ou sobrepostos não são contados automaticamente.'},
    expiry: {title:'Validade Produto', desc:'Enquadre o rótulo e capture uma foto. Digite a data impressa para comparar com a data de hoje; confira o resultado antes de agir.'},
    condition: {title:'Estado produto', desc:'Capture a embalagem e inspecione amassados, rompimentos ou estufamento. A avaliação visual é feita por você; a câmera não decide automaticamente se o produto está seguro.'},
    calories: {title:'Calorias produto', desc:'Informe o alimento e a categoria para consultar uma referência aproximada por 100 g. O valor real varia conforme variedade, marca e preparo.'}
  };
  const todayPt = () => new Intl.DateTimeFormat('pt-BR').format(new Date());
  function setStatus(message, error=false) { status.textContent=message; status.classList.toggle('error',error); }
  function setOutput(title, html) { $('#result-heading').textContent=title; $('#analysis-output').innerHTML=html; }
  function stopCamera() {
    if (scanFrame) cancelAnimationFrame(scanFrame); scanFrame=0;
    if (stream) stream.getTracks().forEach(t=>t.stop()); stream=null; video.srcObject=null;
    liveBadge.style.display='none'; placeholder.hidden=false; startBtn.disabled=false; startBtn.textContent='◉ Ativar câmera'; captureBtn.disabled=true; switchBtn.disabled=true;
  }
  function renderMode() {
    const c=config[mode]; $('#scanner-title').textContent=c.title; $('#mode-description').textContent=c.desc;
    $('#analysis-controls').innerHTML=''; preview.hidden=true; video.hidden=false; photoReady=false; photoDataUrl=null; barcodeCount=0;
    $('#scan-result').style.display='none';
    setOutput('Pronto para começar','<p>Ative a câmera ou selecione uma foto. A imagem só será enviada para análise quando você tocar no botão de IA.</p>');
    if (mode==='quantity') {
      $('#analysis-controls').innerHTML='<label class="field-label">Produto (opcional)<input id="product-name" placeholder="Ex.: arroz 1 kg"></label><label class="field-label">Quantidade conferida<input id="manual-count" type="number" min="0" step="1" placeholder="Informe a contagem física"></label><button class="button button-primary" id="confirm-quantity">Registrar conferência</button>';
      $('#confirm-quantity').onclick=()=>{const n=$('#manual-count').value; const name=$('#product-name').value.trim()||'Produto'; if(n===''){setOutput('Informe a quantidade','<p>Digite a quantidade que você contou fisicamente.</p>');return} setOutput('Conferência registrada',`<p class="result-main">${escapeHtml(name)} · ${Number(n)} unidade(s)</p><p class="result-sub">Leituras de código na sessão: ${barcodeCount}. O contador de códigos não substitui a contagem de unidades.</p>`)};
    } else if (mode==='expiry') {
      $('#analysis-controls').innerHTML=`<label class="field-label">Data de validade impressa<input id="expiry-date" type="date" aria-label="Data de validade"></label><button class="button button-primary" id="check-expiry">Conferir validade</button>`;
      $('#check-expiry').onclick=()=>{const value=$('#expiry-date').value;if(!value){setOutput('Informe uma data','<p>Selecione ou digite a data de validade lida no rótulo.</p>');return}const [y,m,d]=value.split('-').map(Number), exp=new Date(y,m-1,d,23,59,59), today=new Date();const ok=exp>=new Date(today.getFullYear(),today.getMonth(),today.getDate());setOutput(ok?'Produto dentro da validade':'Produto fora da validade',`<p class="result-main ${ok?'good':'bad'}">${ok?'Produto(s) dentro da data de validade!':'Produto(s) fora da data de validade! Providencie a substituição!'}</p><p class="result-sub">Validade informada: ${new Intl.DateTimeFormat('pt-BR').format(exp)} · Hoje: ${todayPt()}.</p>`)};
    } else if (mode==='condition') {
      $('#analysis-controls').innerHTML='<label class="field-label">O que você observou?<select id="condition-state"><option value="ok">Sem dano aparente</option><option value="damage">Amassado, rompido ou estufado</option><option value="uncertain">Não foi possível avaliar</option></select></label><button class="button button-primary" id="confirm-condition">Registrar observação</button>';
      $('#confirm-condition').onclick=()=>{const v=$('#condition-state').value;const good=v==='ok';setOutput(v==='uncertain'?'Conferência inconclusiva':good?'Sem dano aparente':'Dano observado',`<p class="result-main ${good?'good':'bad'}">${v==='uncertain'?'Confira a embalagem em boa iluminação e reavalie.':good?'Produto(s) sem dano(s) aparente(s)!':'Produto(s) com dano(s) de embalagem. Providencie a substituição!'}</p><p class="result-sub">Registro visual feito pelo operador. Não é uma avaliação de segurança alimentar.</p>`)};
    } else {
      $('#analysis-controls').innerHTML='<div class="inline-fields"><label class="field-label">Categoria<select id="food-category"><option>Frutas</option><option>Verduras</option><option>Legumes</option><option>Carnes</option><option>Processados</option></select></label><label class="field-label">Porção (g)<input id="food-grams" type="number" min="1" value="100"></label></div><label class="field-label">Alimento<input id="food-name" placeholder="Ex.: banana, alface, frango"></label><button class="button button-primary" id="estimate-calories">Estimar calorias</button>';
      $('#estimate-calories').onclick=estimateCalories;
    }
    const aiConsent=document.createElement('label'); aiConsent.className='ai-consent'; aiConsent.innerHTML='<input type="checkbox" id="ai-consent"><span>Entendo que esta foto será enviada ao serviço de IA configurado para análise.</span>'; $('#analysis-controls').append(aiConsent);
    const aiButton=document.createElement('button'); aiButton.className='button ai-button'; aiButton.id='analyze-with-ai'; aiButton.textContent='✦ Analisar foto com IA'; aiButton.disabled=true; aiButton.addEventListener('click',analyzeWithAI); $('#analysis-controls').append(aiButton);
    $('#ai-consent').addEventListener('change',e=>{aiButton.disabled=!e.target.checked});
    const aiNote=document.createElement('p'); aiNote.className='ai-explainer'; aiNote.textContent='A análise é uma estimativa e pode errar; não substitui a conferência humana. Com seu consentimento, a imagem é enviada ao serviço OpenAI configurado no Cloudflare Worker. Consulte as políticas da OpenAI sobre o tratamento de dados.'; $('#analysis-controls').append(aiNote);
  }
  function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function compressImageElement(element, width, height) {
    const scale=Math.min(1,1600/Math.max(width,height));
    const workCanvas=document.createElement('canvas'); workCanvas.width=Math.max(1,Math.round(width*scale)); workCanvas.height=Math.max(1,Math.round(height*scale));
    workCanvas.getContext('2d').drawImage(element,0,0,workCanvas.width,workCanvas.height);
    return workCanvas.toDataURL('image/jpeg',0.78);
  }
  function renderAIResult(data) {
    const conf=data.confidence?`<p class="result-sub">Confiança estimada: ${escapeHtml(data.confidence)}.</p>`:'';
    const notes=data.notes||data.uncertainty_note||'';
    const noteHtml=notes?`<p class="result-sub">${escapeHtml(notes)}</p>`:'';
    if(mode==='quantity'){
      const items=Array.isArray(data.items)?data.items:[];
      const listing=items.map(item=>`<li>${escapeHtml(item.name||'Produto não identificado')}: ${typeof item.visible_count==='number'&&Number.isFinite(item.visible_count)?item.visible_count:'?'} visível(is)</li>`).join('');
      const total=typeof data.total_visible_count==='number'&&Number.isFinite(data.total_visible_count)?data.total_visible_count:null;
      return `<p class="result-main">${total===null?'Contagem inconclusiva':`Aproximadamente ${total} unidade(s) visível(is)`}</p>${listing?`<ul>${listing}</ul>`:''}${conf}${noteHtml}<p class="result-sub">A estimativa considera apenas unidades separadas e visíveis na foto.</p>`;
    }
    if(mode==='expiry'){
      const labels={within:'Produto(s) dentro da data de validade!',expired:'Produto(s) fora da data de validade! Providencie a substituição!',unclear:'Não foi possível confirmar a validade.'};
      const label=labels[data.status]||labels.unclear;
      return `<p class="result-main ${data.status==='expired'?'bad':data.status==='within'?'good':''}">${escapeHtml(label)}</p>${data.printed_date?`<p class="result-sub">Data lida: ${escapeHtml(data.printed_date)}${data.expiry_date_iso?` (${escapeHtml(data.expiry_date_iso)})`:''}.</p>`:''}${conf}${noteHtml}<p class="result-sub">Confira se a data lida corresponde ao campo de validade, e não à fabricação ou ao lote.</p>`;
    }
    if(mode==='condition'){
      const label=data.status==='damaged'?'Possível dano visível':data.status==='ok'?'Nenhum dano evidente na foto':'Inspeção inconclusiva';
      return `<p class="result-main ${data.status==='damaged'?'bad':data.status==='ok'?'good':''}">${escapeHtml(label)}</p>${Array.isArray(data.observations)&&data.observations.length?`<ul>${data.observations.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul>`:''}${conf}${noteHtml}<p class="result-sub">A análise não confirma segurança alimentar. Faça a inspeção física.</p>`;
    }
    const kcal=data.calories_per_100g;
    return `<p class="result-main">${typeof kcal==='number'&&Number.isFinite(kcal)?`${Math.round(kcal)} kcal por 100 g`:'Estimativa inconclusiva'}</p>${data.product_name?`<p class="result-sub">${escapeHtml(data.product_name)} · ${escapeHtml(data.category||'categoria não identificada')}</p>`:''}${conf}${noteHtml}<p class="result-sub">Estimativa visual aproximada; rótulo nutricional ou base de dados é mais confiável.</p>`;
  }
  async function analyzeWithAI(event){
    const button=event.currentTarget;
    if(!photoDataUrl){setOutput('Capture ou selecione uma foto','<p>Ative a câmera e toque em “Capturar foto”, ou escolha uma imagem antes de analisar.</p>');return}
    if(!apiUrl){setOutput('Falta configurar o serviço de IA','<p>Defina a URL do Worker em <code>api-config.js</code> e publique novamente o site.</p>');return}
    button.disabled=true;button.textContent='Analisando imagem…';setOutput('Analisando com IA','<p>A imagem está sendo enviada para o serviço configurado. Aguarde a resposta.</p>');
    try{
      const extra={};
      if(mode==='expiry'){const now=new Date();extra.today=`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;extra.operator_date=$('#expiry-date')?.value||''}
      if(mode==='quantity')extra.product_name=$('#product-name')?.value||'';
      if(mode==='calories'){extra.product_name=$('#food-name')?.value||'';extra.category=$('#food-category')?.value||'';extra.portion_grams=Number($('#food-grams')?.value)||100}
      const response=await fetch(apiUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode,image:photoDataUrl,...extra})});
      const result=await response.json().catch(()=>({error:'Resposta inválida do serviço.'}));
      if(!response.ok)throw new Error(result.error||`Serviço indisponível (${response.status}).`);
      setOutput('Resultado da análise por IA',renderAIResult(result.analysis||result));
    }catch(error){setOutput('Não foi possível analisar',`<p>${escapeHtml(error.message||'Verifique sua conexão e a configuração do serviço.')}</p>`)}
    finally{button.disabled=false;button.textContent='✦ Analisar foto com IA'}
  }
  function estimateCalories(){const name=$('#food-name').value.trim();const cat=$('#food-category').value;const grams=Number($('#food-grams').value)||100;if(!name){setOutput('Informe o alimento','<p>Escreva o nome do alimento para ver uma referência calórica.</p>');return}const db={banana:89,maçã:52,laranja:47,uva:69,morango:32,alface:15,couve:32,espinafre:23,cenoura:41,tomate:18,batata:77,mandioca:160,frango:165,carne:250,boi:250,peixe: fishCalories(),arroz:130,pão:265,biscoito:450,queijo:350};function fishCalories(){return 128}const key=Object.keys(db).find(k=>name.toLocaleLowerCase('pt-BR').includes(k));const per100=key?db[key]:({Frutas:60,Verduras:25,Legumes:55,Carnes:210,Processados:320}[cat]);const kcal=Math.round(per100*grams/100);setOutput('Estimativa calórica',`<p class="result-main">${kcal} kcal · ${grams} g</p><p class="result-sub">${escapeHtml(name)} · categoria ${cat} · valor aproximado (${per100} kcal/100 g). A composição e o preparo alteram o resultado.</p>`)}
  async function beginCamera(){if(!window.isSecureContext){setStatus('A câmera exige HTTPS ou localhost. Abra este site por uma URL segura; arquivos locais e HTTP comum não permitem acesso.',true);return}if(!navigator.mediaDevices?.getUserMedia){setStatus('Este navegador não oferece acesso à câmera. Atualize o navegador ou tente Chrome, Edge ou Safari recentes.',true);return}startBtn.disabled=true;setStatus('Solicitando permissão da câmera…');try{const preferred=devices.length?devices[cameraIndex]?.deviceId:undefined;const constraints={audio:false,video:preferred?{deviceId:{exact:preferred}}:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}};stream=await navigator.mediaDevices.getUserMedia(constraints);video.srcObject=stream;await video.play();placeholder.hidden=true;video.hidden=false;preview.hidden=true;photoReady=false;liveBadge.style.display='block';startBtn.textContent='■ Desligar câmera';startBtn.disabled=false;captureBtn.disabled=false;devices=await navigator.mediaDevices.enumerateDevices().then(ds=>ds.filter(d=>d.kind==='videoinput'));switchBtn.disabled=devices.length<2;setStatus('Câmera ativa. Posicione o produto dentro da moldura.');setupBarcode();}catch(e){startBtn.disabled=false;startBtn.textContent='◉ Ativar câmera';const msgs={NotAllowedError:'Permissão negada. Autorize a câmera nas configurações do navegador e tente novamente.',NotFoundError:'Nenhuma câmera foi encontrada ou ela está indisponível.',NotReadableError:'A câmera está sendo usada por outro aplicativo. Feche-o e tente novamente.',OverconstrainedError:'A câmera selecionada não está disponível. Troque de câmera e tente novamente.',SecurityError:'O navegador bloqueou a câmera. Use HTTPS ou localhost.'};setStatus(msgs[e.name]||`Não foi possível iniciar a câmera (${e.name||'erro'}). Confira a permissão e tente novamente.`,true)}}
  async function setupBarcode(){detector=null;if(!('BarcodeDetector'in window)){setStatus('Vídeo ativo. Leitura automática de códigos de barras não é suportada neste navegador; capture a foto e registre a contagem manualmente.');return}try{const formats=await BarcodeDetector.getSupportedFormats();detector=new BarcodeDetector({formats:formats.filter(f=>['ean_13','ean_8','upc_a','upc_e','code_128','qr_code'].includes(f))});scanBarcodes()}catch{setStatus('Vídeo ativo. Leitura de código indisponível; use a conferência manual.')}}
  async function scanBarcodes(){if(!stream||!detector)return;try{if(video.readyState>=2){const codes=await detector.detect(video);if(codes.length){const now=Date.now();const code=codes[0].rawValue;if(code!==lastCode||now-lastCodeAt>1800){lastCode=code;lastCodeAt=now;barcodeCount++;$('#scan-result-text').textContent=`${code} · ${barcodeCount} leitura(s)`;$('#scan-result').style.display='block';if(mode==='quantity')setOutput('Código reconhecido',`<p class="result-main">${escapeHtml(code)}</p><p class="result-sub">${barcodeCount} leitura(s) recente(s). Um código identifica uma embalagem; confirme o total físico.</p>`);}}} }catch{}scanFrame=requestAnimationFrame(scanBarcodes)}
  function capture(){if(!stream||!video.videoWidth){setStatus('Aguarde a imagem da câmera e tente novamente.',true);return}canvas.width=video.videoWidth;canvas.height=video.videoHeight;canvas.getContext('2d').drawImage(video,0,0);photoDataUrl=compressImageElement(canvas,canvas.width,canvas.height);preview.src=photoDataUrl;preview.hidden=false;video.hidden=true;photoReady=true;setStatus('Foto capturada. Toque em “Analisar foto com IA” para enviar ao serviço configurado.');if(mode==='expiry')setOutput('Foto capturada','<p>Toque em “Analisar foto com IA” para tentar ler a data impressa.</p>');else if(mode==='condition')setOutput('Foto capturada','<p>Toque em “Analisar foto com IA” para procurar sinais visíveis de dano.</p>')}
  function loadPhoto(file){if(!file)return;if(!file.type.startsWith('image/')){setStatus('Selecione um arquivo de imagem.',true);return}const url=URL.createObjectURL(file);preview.onload=()=>{video.hidden=true;preview.hidden=false;photoReady=true;photoDataUrl=compressImageElement(preview,preview.naturalWidth,preview.naturalHeight);setStatus('Foto carregada. Toque em “Analisar foto com IA” para enviá-la ao serviço configurado.');if(mode==='expiry')setOutput('Foto carregada','<p>Toque em “Analisar foto com IA” para tentar ler a data impressa.</p>');if(mode==='condition')setOutput('Foto carregada','<p>Toque em “Analisar foto com IA” para procurar sinais visíveis de dano.</p>');URL.revokeObjectURL(url)};preview.src=url}
  document.querySelectorAll('.tool-card').forEach(btn=>btn.addEventListener('click',()=>{stopCamera();mode=btn.dataset.mode;renderMode();scanner.classList.remove('hidden');scanner.scrollIntoView({behavior:'smooth',block:'start'})}));
  $('#close-scanner').addEventListener('click',()=>{stopCamera();scanner.classList.add('hidden');$('#inicio').scrollIntoView({behavior:'smooth'})});
  startBtn.addEventListener('click',()=>{if(stream){stopCamera();setStatus('Câmera desligada.');return}beginCamera()});
  captureBtn.addEventListener('click',capture);
  switchBtn.addEventListener('click',async()=>{if(!devices.length)return;cameraIndex=(cameraIndex+1)%devices.length;stopCamera();await beginCamera()});
  photoInput.addEventListener('change',e=>loadPhoto(e.target.files?.[0]));
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&stream){stream.getTracks().forEach(t=>t.enabled=false);setStatus('Câmera pausada enquanto a página está em segundo plano. Volte para continuar.')}else if(stream){stream.getTracks().forEach(t=>t.enabled=true);setStatus('Câmera ativa. Posicione o produto dentro da moldura.')}});
  window.addEventListener('pagehide',stopCamera);
})();
