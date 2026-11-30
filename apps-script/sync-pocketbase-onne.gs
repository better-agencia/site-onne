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

  var stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss');
  var row = headers.map(function (h, i) {
    if (i === 0 || norm(h) === 'datahora') return stamp;
    var key = keyByHeader[i];
    var value = np.hasOwnProperty(key) ? np[key] : '';
    /* O painel de WhatsApp envia "telefone"; os forms enviam "whatsapp". */
    if (key === 'whatsapp' && value === '') value = np.telefone || '';
    return value;
  });
  sh.appendRow(row);
  return sh.getName();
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
  var sheetName;
  try {
    sheetName = sheet_(e);
  } catch (err) {
    sheetName = 'erro: ' + String(err);
  }

  var crm;
  try {
    crm = pbCreateLead_(mapLead_(p));
  } catch (err) {
    crm = { ok: false, error: String(err) };
  }

  return ContentService
    .createTextOutput(JSON.stringify({
      status: crm.ok ? 'success' : 'partial',
      message: crm.ok ? 'Lead registrado no CRM' : 'Lead salvo na planilha, mas falhou no CRM',
      sheet: sheetName,
      pocketbase: crm
    }))
    .setMimeType(ContentService.MimeType.JSON);
}
