/* ONNE (site completo) — Apps Script do formulário → planilha + CRM PocketBase
   ---------------------------------------------------------------------------
   Onde usar: planilha "Leads ONNE" (aba Leads), Extensões → Apps Script.
   Substitua o Code.gs pelo conteúdo deste arquivo e publique uma nova versão.
   A URL /exec usada por public/assets/js/main.js continua a mesma.

   Credenciais do CRM ficam em Projeto → Propriedades do script (nunca no código):
     PB_EMAIL     = usuário admin da conta Onne no CRM
     PB_PASSWORD  = senha atual desse usuário

   appsscript.json precisa dos escopos:
     "oauthScopes": [
       "https://www.googleapis.com/auth/script.external_request",
       "https://www.googleapis.com/auth/spreadsheets"
     ]
*/

var PB_URL = 'https://bd-clientes-pocketbase.9lzhv3.easypanel.host';
var PB_COLLECTION = 'leads';
var CONTA_CLIENTE = 'Onne';
var TARGET_SHEET = 'Leads';
var SYNC_HEADER = 'Sincronizado no CRM';

var ACCENTS = 'áàãâäéêèíìóõôöúüç';
var PLAIN = 'aaaaaeeeeiioooouuuc';

function norm(s) {
  s = String(s == null ? '' : s).toLowerCase();
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    var idx = ACCENTS.indexOf(c);
    out += idx > -1 ? PLAIN.charAt(idx) : c;
  }
  return out.replace(/[^a-z0-9]/g, '');
}

/* Cabeçalhos amigáveis da planilha completa (ordem atual). Colunas extras
   criadas automaticamente a partir das chaves cruas enviadas pelo site. */
var CANONICAL_HEADERS = [
  'Data / Hora', 'Cliente', 'Formulário', 'Página de origem (path)',
  'Título da página', 'URL completa', 'Referrer', 'Nome', 'Empresa', 'E-mail',
  'WhatsApp / Telefone', 'Área (código)', 'Vertical / Fila', 'Mensagem',
  'Consentimento', 'UTM Source', 'UTM Medium', 'UTM Campaign', 'UTM Term',
  'UTM Content', 'GCLID', 'FBCLID', 'Cultura principal', 'Área em hectares',
  'Estrutura de apoio', 'Cidade / Estado', 'Quando pretende começar',
  'Seu momento (experiência)', 'Aplicação / projeto', 'Perfil da cotação',
  'Modelo ou ID da unidade', 'Modalidade (CAPEX/OPEX)', 'Modelo do equipamento',
  'Número de série', 'Em garantia?', 'Formato preferido', 'Quantidade de pessoas'
];

/* Chave normalizada enviada pelo site → coluna amigável na planilha. */
var HEADER_BY_KEY = {
  data: 'Data / Hora',
  cliente: 'Cliente',
  formulario: 'Formulário',
  origem: 'Página de origem (path)',
  pagina: 'Título da página',
  url: 'URL completa',
  referrer: 'Referrer',
  nome: 'Nome',
  empresa: 'Empresa',
  email: 'E-mail',
  whatsapp: 'WhatsApp / Telefone',
  telefone: 'WhatsApp / Telefone',
  area: 'Área (código)',
  vertical: 'Vertical / Fila',
  mensagem: 'Mensagem',
  consentimento: 'Consentimento',
  utmsource: 'UTM Source',
  utmmedium: 'UTM Medium',
  utmcampaign: 'UTM Campaign',
  utmterm: 'UTM Term',
  utmcontent: 'UTM Content',
  gclid: 'GCLID',
  fbclid: 'FBCLID',
  cultura: 'Cultura principal',
  hectares: 'Área em hectares',
  estrutura: 'Estrutura de apoio',
  cidade: 'Cidade / Estado',
  prazo: 'Quando pretende começar',
  experiencia: 'Seu momento (experiência)',
  aplicacao: 'Aplicação / projeto',
  perfil: 'Perfil da cotação',
  unidade: 'Modelo ou ID da unidade',
  modalidade: 'Modalidade (CAPEX/OPEX)',
  modelo: 'Modelo do equipamento',
  numeroserie: 'Número de série',
  garantia: 'Em garantia?',
  formato: 'Formato preferido',
  quantidadepessoas: 'Quantidade de pessoas'
};

/* ------------------------------ Planilha ---------------------------------- */

function sheet_(e) {
  var p = (e && e.parameter) || {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var all = ss.getSheets();
  var sh = null;
  for (var i = 0; i < all.length; i++) {
    if (String(all[i].getName()).toLowerCase() === TARGET_SHEET.toLowerCase()) { sh = all[i]; break; }
  }
  if (!sh) {
    var idx = parseInt(p.gid, 10);
    if (isNaN(idx) || idx < 0) idx = 0;
    sh = all[idx] || all[0];
  }

  var headers = [];
  var last = sh.getLastColumn();
  if (last > 0) {
    headers = sh.getRange(1, 1, 1, last).getValues()[0].map(function (h) {
      return String(h == null ? '' : h).trim();
    });
  }
  if (!headers.length || sh.getLastRow() <= 1) {
    headers = CANONICAL_HEADERS.slice();
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }

  /* Cada cabeçalho amigável aponta para a chave crua enviada pelo site. */
  var keyByHeader = headers.map(function (h) {
    var hn = norm(h);
    for (var k in HEADER_BY_KEY) {
      if (norm(HEADER_BY_KEY[k]) === hn) return k;
    }
    return hn;
  });
  var np = {};
  Object.keys(p).forEach(function (k) { np[norm(k)] = p[k]; });

  /* Garante uma coluna para cada parâmetro novo enviado pelo site. */
  Object.keys(p).forEach(function (k) {
    var nk = norm(k);
    if (nk === 'gid' || keyByHeader.indexOf(nk) > -1 || HEADER_BY_KEY[nk]) return;
    var header = HEADER_BY_KEY[nk] || k;
    headers.push(header);
    keyByHeader.push(nk);
    sh.getRange(1, headers.length).setValue(header);
  });

  /* Última coluna: marcação de OK para os leads já enviados ao CRM. */
  if (headers.indexOf(SYNC_HEADER) === -1) {
    headers.push(SYNC_HEADER);
    keyByHeader.push(norm(SYNC_HEADER));
    sh.getRange(1, headers.length).setValue(SYNC_HEADER);
  }

  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss');
  var row = headers.map(function (h, i) {
    if (i === 0 || norm(h) === 'datahora') return stamp;
    var key = keyByHeader[i];
    var value = np.hasOwnProperty(key) ? np[key] : '';
    /* O painel de WhatsApp envia "telefone"; os forms enviam "whatsapp". */
    if (key === 'whatsapp' && value === '') value = np.telefone || '';
    return value;
  });
  var targetRow = sh.getLastRow() + 1;
  sh.appendRow(row);
  return {
    sheet: sh,
    row: targetRow,
    syncCol: headers.indexOf(SYNC_HEADER) + 1,
    headers: headers
  };
}

/* ------------------------------ PocketBase -------------------------------- */

function pbCredentials_() {
  var props = PropertiesService.getScriptProperties();
  var email = props.getProperty('PB_EMAIL');
  var password = props.getProperty('PB_PASSWORD');
  if (!email || !password) {
    throw new Error('Configure PB_EMAIL e PB_PASSWORD em Projeto → Propriedades do script.');
  }
  return { email: email, password: password };
}

function pbToken_() {
  var creds = pbCredentials_();
  var res = UrlFetchApp.fetch(PB_URL + '/api/collections/users/auth-with-password', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ identity: creds.email, password: creds.password }),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var text = res.getContentText();
  if (code < 200 || code >= 300) throw new Error('Falha no login PocketBase (' + code + '): ' + text);
  var data = JSON.parse(text);
  if (!data.token) throw new Error('PocketBase não retornou token: ' + text);
  return data.token;
}

function pbCreateLead_(payload) {
  var res = UrlFetchApp.fetch(PB_URL + '/api/collections/' + PB_COLLECTION + '/records', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: pbToken_() },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var text = res.getContentText();
  if (code < 200 || code >= 300) throw new Error('Falha ao criar lead (' + code + '): ' + text);
  return { ok: true, id: JSON.parse(text).id };
}

/* Chaves do site (normalizadas) → destino em dados_extras. */
var EXTRA_KEYS = {
  vertical: 'vertical',
  mensagem: 'mensagem',
  consentimento: 'consentimento',
  formulario: 'formulario',
  origem: 'pagina_origem',
  pagina: 'pagina',
  url: 'url',
  referrer: 'referrer',
  enviadoem: 'enviado_em',
  utmcampaign: 'utm_campaign',
  utmterm: 'utm_term',
  utmcontent: 'utm_content',
  gclid: 'gclid',
  fbclid: 'fbclid',
  cultura: 'cultura',
  hectares: 'hectares',
  estrutura: 'estrutura',
  cidade: 'cidade',
  prazo: 'prazo',
  experiencia: 'experiencia',
  aplicacao: 'aplicacao',
  perfil: 'perfil',
  unidade: 'unidade',
  modalidade: 'modalidade',
  modelo: 'modelo',
  numeroserie: 'numero_serie',
  garantia: 'garantia',
  formato: 'formato',
  quantidadepessoas: 'quantidade_pessoas'
};

function firstValue_(np, keys) {
  for (var i = 0; i < keys.length; i++) {
    var v = np[keys[i]];
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function pbDate_(value) {
  if (!value) return '';
  var d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, 'UTC', "yyyy-MM-dd HH:mm:ss.SSS'Z'");
}

function mapLead_(params) {
  var np = {};
  Object.keys(params || {}).forEach(function (k) { np[norm(k)] = params[k]; });

  var payload = {
    conta_cliente: CONTA_CLIENTE,
    nome: firstValue_(np, ['nome']),
    email: firstValue_(np, ['email']),
    /* whatsapp (forms) e telefone (painel de WhatsApp) viram a mesma coluna. */
    whatsapp: firstValue_(np, ['whatsapp', 'telefone']),
    nome_empresa: firstValue_(np, ['empresa']),
    /* area é campanha/funil; não duplica em dados_extras. */
    campanha: firstValue_(np, ['area']),
    utm_source: firstValue_(np, ['utmsource']),
    utm_medium: firstValue_(np, ['utmmedium']),
    status: 'Novo'
  };

  var enviadoEm = firstValue_(np, ['enviadoem']);
  var created = pbDate_(enviadoEm);
  if (created) payload.created = created;

  var extras = {};
  Object.keys(EXTRA_KEYS).forEach(function (key) {
    var v = firstValue_(np, [key]);
    if (v !== '') extras[EXTRA_KEYS[key]] = v;
  });
  if (enviadoEm && !extras.enviado_em) extras.enviado_em = enviadoEm;

  Object.keys(extras).forEach(function (k) {
    if (extras[k] === '' || extras[k] === null || extras[k] === undefined) delete extras[k];
  });
  payload.dados_extras = extras;
  return payload;
}

/* -------------------------------- Entrada --------------------------------- */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var info;
  try {
    info = sheet_(e);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'partial', message: 'Falha ao gravar na planilha', error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var crm;
  try {
    crm = pbCreateLead_(mapLead_(p));
  } catch (err) {
    crm = { ok: false, error: String(err) };
  }

  var mark = crm.ok
    ? 'OK ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss') + ' · ' + crm.id
    : 'ERRO ' + String(crm.error).slice(0, 200);
  try { info.sheet.getRange(info.row, info.syncCol).setValue(mark); } catch (err) {}

  return ContentService
    .createTextOutput(JSON.stringify({
      status: crm.ok ? 'success' : 'partial',
      message: crm.ok ? 'Lead registrado no CRM' : 'Lead salvo na planilha, mas falhou no CRM',
      sheet: info.sheet.getName(),
      pocketbase: crm
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/* --------------------- Sincronização das linhas antigas -------------------- */

function getLeadSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName()).toLowerCase() === TARGET_SHEET.toLowerCase()) return sheets[i];
  }
  return sheets[0];
}

/* Cria a coluna final na abertura da planilha, sem precisar de um lead novo. */
function garantirColunaSync_() {
  var sh = getLeadSheet_();
  if (!sh) return false;
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) {
    return String(h == null ? '' : h).trim();
  });
  if (headers.indexOf(SYNC_HEADER) !== -1) return false;
  sh.getRange(1, headers.length + 1).setValue(SYNC_HEADER);
  return true;
}

/* Pede as credenciais na hora e guarda nas propriedades do script (não no código). */
function configurarCredenciais() {
  var ui = SpreadsheetApp.getUi();
  var email = ui.prompt('CRM Onne', 'E-mail de integração:', ui.ButtonSet.OK_CANCEL);
  if (email.getSelectedButton() !== ui.Button.OK) return;
  var senha = ui.prompt('CRM Onne', 'Senha do usuário de integração:', ui.ButtonSet.OK_CANCEL);
  if (senha.getSelectedButton() !== ui.Button.OK) return;
  PropertiesService.getScriptProperties().setProperties({
    PB_EMAIL: email.getResponseText().trim(),
    PB_PASSWORD: senha.getResponseText()
  });
  ui.alert('Credenciais salvas nas propriedades do script.');
}

function criarColunaSincronizacao() {
  var criada = garantirColunaSync_();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    criada ? 'Coluna "' + SYNC_HEADER + '" criada.' : 'A coluna já existe.',
    'Onne → CRM', 6
  );
}

function onOpen() {
  try { garantirColunaSync_(); } catch (err) {}
  SpreadsheetApp.getUi()
    .createMenu('Onne')
    .addItem('Configurar credenciais do CRM', 'configurarCredenciais')
    .addItem('Criar coluna de sincronização', 'criarColunaSincronizacao')
    .addItem('Sincronizar leads pendentes com o CRM', 'sincronizarPlanilha')
    .addItem('Instalar sincronização automática (10 min)', 'instalarTrigger')
    .addItem('Diagnóstico (aba \"Diagnóstico CRM\")', 'diagnostico')
    .addToUi();
}

function keyForHeader_(header) {
  var hn = norm(header);
  for (var k in HEADER_BY_KEY) {
    if (norm(HEADER_BY_KEY[k]) === hn) return k;
  }
  return hn;
}

/* Reconstrói os parâmetros do site a partir de uma linha da planilha. */
function rowToParams_(headers, values) {
  var np = {};
  headers.forEach(function (h, i) {
    var key = keyForHeader_(h);
    var value = values[i];
    if (value === '' || value === null || value === undefined) return;
    if (np[key] === undefined || np[key] === '') np[key] = String(value).trim();
  });
  return np;
}

/* Localiza a linha de cabeçalhos (pode não ser a linha 1). */
function localizarCabecalho_(sh) {
  var total = Math.min(10, sh.getLastRow());
  var data = sh.getRange(1, 1, Math.max(1, total), sh.getLastColumn()).getValues();
  var clean = function (h) { return String(h == null ? '' : h).trim(); };
  for (var r = 0; r < data.length; r++) {
    var keys = data[r].map(norm);
    if (keys.indexOf('nome') !== -1 && (keys.indexOf('email') !== -1 || keys.indexOf('whatsapp') !== -1)) {
      return { row: r + 1, headers: data[r].map(clean) };
    }
  }
  return { row: 1, headers: data.length ? data[0].map(clean) : [] };
}

function sincronizarPlanilha() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getLeadSheet_();
  if (!sh || sh.getLastRow() < 2) {
    var msg = 'Nenhuma linha de lead encontrada na aba ' + (sh ? sh.getName() : '(nenhuma)');
    Logger.log(msg);
    if (ss) ss.toast(msg, 'Onne → CRM', 8);
    return;
  }

  var cabecalho = localizarCabecalho_(sh);
  var headers = cabecalho.headers;
  if (headers.indexOf(SYNC_HEADER) === -1) {
    headers.push(SYNC_HEADER);
    sh.getRange(cabecalho.row, headers.length).setValue(SYNC_HEADER);
  }
  var syncCol = headers.indexOf(SYNC_HEADER) + 1;
  var lastCol = Math.max(headers.length, sh.getLastColumn());
  var firstDataRow = cabecalho.row + 1;
  var totalRows = sh.getLastRow() - firstDataRow + 1;
  if (totalRows <= 0) {
    ss.toast('Não há linhas de dados abaixo do cabeçalho.', 'Onne → CRM', 8);
    return;
  }
  var values = sh.getRange(firstDataRow, 1, totalRows, lastCol).getValues();

  var ok = 0, erros = 0, pulados = 0, vazios = 0;
  values.forEach(function (row, idx) {
    var linha = firstDataRow + idx;
    var atual = String(row[syncCol - 1] == null ? '' : row[syncCol - 1]).trim();
    if (/^OK/i.test(atual)) { pulados++; return; }
    var np = rowToParams_(headers, row);
    if (!np.nome && !np.email && !np.whatsapp && !np.telefone) {
      vazios++;
      Logger.log('Linha ' + linha + ' pulada: sem nome/e-mail/whatsapp. Cabeçalhos: ' + headers.slice(0, 12).join(' | '));
      return;
    }
    try {
      var crm = pbCreateLead_(mapLead_(np));
      sh.getRange(linha, syncCol).setValue(
        'OK ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss') + ' · ' + crm.id
      );
      ok++;
    } catch (err) {
      sh.getRange(linha, syncCol).setValue('ERRO ' + String(err).slice(0, 200));
      erros++;
      Logger.log('Linha ' + linha + ': ' + String(err));
    }
  });

  var resumo = 'Sincronizados: ' + ok + ' | Já marcados: ' + pulados + ' | Sem dados: ' + vazios + ' | Erros: ' + erros;
  Logger.log(resumo + ' | aba: ' + sh.getName() + ' | cabeçalho linha ' + cabecalho.row + ' | coluna OK: ' + syncCol + ' | linhas: ' + totalRows);
  ss.toast(resumo, 'Onne → CRM', 10);
}

function instalarTrigger() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sincronizarPlanilha') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sincronizarPlanilha')
    .timeBased()
    .everyMinutes(10)
    .create();
  ss.toast('Sincronização automática instalada (a cada 10 minutos).', 'Onne → CRM', 10);
}

/* Grava um relatório do que o script está vendo numa aba Diagnóstico CRM. */
function diagnostico() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = getLeadSheet_();
  var linhas = [];
  linhas.push('Planilha ativa: ' + (ss ? ss.getName() : '(nenhuma)'));
  linhas.push('Aba usada para leads: ' + (sh ? sh.getName() : '(nenhuma)'));
  if (!sh) {
    Logger.log(linhas.join('\n'));
    return;
  }

  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  linhas.push('Linhas: ' + lastRow + ' | Colunas: ' + lastCol);
  var cabecalho = localizarCabecalho_(sh);
  var headers = cabecalho.headers;
  linhas.push('Linha do cabeçalho: ' + cabecalho.row);
  linhas.push('Primeiros cabeçalhos: ' + headers.slice(0, 8).join(' | '));
  linhas.push('Últimos cabeçalhos: ' + headers.slice(-6).join(' | '));

  var syncIdx = headers.indexOf(SYNC_HEADER) + 1;
  linhas.push('Coluna "' + SYNC_HEADER + '": ' + (syncIdx ? syncIdx + ' (' + columnLetter_(syncIdx) + ')' : 'NÃO EXISTE'));
  if (syncIdx) {
    var marks = sh.getRange(cabecalho.row + 1, syncIdx, Math.max(1, lastRow - cabecalho.row), 1).getValues().map(function (r) {
      return String(r[0] == null ? '' : r[0]).trim();
    });
    var ok = marks.filter(function (v) { return /^OK/i.test(v); }).length;
    var err = marks.filter(function (v) { return /^ERRO/i.test(v); }).length;
    linhas.push('Marcados OK: ' + ok + ' | ERRO: ' + err + ' | em branco: ' + (marks.length - ok - err));
    if (err) linhas.push('Exemplo de ERRO: ' + marks.filter(function (v) { return /^ERRO/i.test(v); })[0]);
  }

  var props = PropertiesService.getScriptProperties();
  linhas.push('PB_EMAIL: ' + (props.getProperty('PB_EMAIL') || 'NÃO CONFIGURADO'));
  linhas.push('PB_PASSWORD: ' + (props.getProperty('PB_PASSWORD') ? 'configurado' : 'NÃO CONFIGURADO'));
  try { pbToken_(); linhas.push('Login no PocketBase: OK'); }
  catch (e) { linhas.push('Login no PocketBase: ERRO ' + String(e)); }

  if (lastRow > cabecalho.row) {
    var sample = rowToParams_(headers, sh.getRange(cabecalho.row + 1, 1, 1, lastCol).getValues()[0]);
    linhas.push('Exemplo de lead da linha ' + (cabecalho.row + 1) + ': ' + JSON.stringify(mapLead_(sample)));
  }

  Logger.log(linhas.join('\n'));
  var ds = ss.getSheetByName('Diagnóstico CRM') || ss.insertSheet('Diagnóstico CRM');
  ds.clear();
  linhas.forEach(function (texto, i) { ds.getRange(i + 1, 1).setValue(texto); });
  ss.toast('Diagnóstico gravado na aba "Diagnóstico CRM".', 'Onne → CRM', 8);
}

function columnLetter_(n) {
  var s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}
