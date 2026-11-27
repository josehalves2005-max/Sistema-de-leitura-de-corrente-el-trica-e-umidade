const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
const PORTA = 5000;

const LIMITE_ENERGIA = 5.0; // Amperes (A)
const LIMITE_AGUA = 70.0;   // Umidade / Fluxo (%)
const MAX_REGISTROS = 300;  // Retencao maxima no SQLite real
const TENSAO_REDE = 127;    // Volts (127V)
const TARIFA_KWH = 0.85;    // R$ por kWh (Energia)
const TARIFA_M3_AGUA = 7.50; // R$ por m3 (Agua + Saneamento)

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Memoria isolada para o Modo Simulacao
let estadoSimulacao = {
  energiaAtual: 3.1,
  aguaAtual: 42.0,
  historicoEnergia: [],
  historicoAgua: []
};

const db = new sqlite3.Database('./meu_big_data.db', (erro) => {
  if (erro) {
    console.error('[ERRO BANCO] Falha ao conectar no SQLite:', erro.message);
  } else {
    console.log('[BANCO] Conectado ao arquivo meu_big_data.db (Dados Reais)');
    garantirEstruturaBanco();
  }
});

function garantirEstruturaBanco() {
  db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS consumo_energia (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      valor_leitura REAL,
      horario TEXT
    )`);
    db.run(`CREATE TABLE IF NOT EXISTS consumo_agua (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      valor_leitura REAL,
      horario TEXT
    )`);

    // Limpa registros de sessoes anteriores ao ligar o servidor
    db.run(`DELETE FROM consumo_energia`);
    db.run(`DELETE FROM consumo_agua`);
    console.log('[BANCO] Registros antigos limpos. Pronto para a sessao atual.');
  });
}

function gerarCarimboTempo() {
  const agora = new Date();
  const dia = String(agora.getDate()).padStart(2, '0');
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const hora = String(agora.getHours()).padStart(2, '0');
  const min = String(agora.getMinutes()).padStart(2, '0');
  const seg = String(agora.getSeconds()).padStart(2, '0');
  return `${dia}/${mes} ${hora}:${min}:${seg}`;
}

function registrarLeituraReal(tabela, valor) {
  return new Promise((resolve, reject) => {
    const horario = gerarCarimboTempo();
    db.run(
      `INSERT INTO ${tabela} (valor_leitura, horario) VALUES (?, ?)`,
      [valor, horario],
      function (erro) {
        if (erro) return reject(erro);
        db.run(
          `DELETE FROM ${tabela} WHERE id NOT IN (
            SELECT id FROM ${tabela} ORDER BY id DESC LIMIT ?
          )`,
          [MAX_REGISTROS]
        );
        resolve(this.lastID);
      }
    );
  });
}

// Rota 1: Recebe dados reais do Wokwi
app.post(['/', '/receber_dados', '/dados', '/sensor', '/api/dados'], async (req, res) => {
  try {
    const payload = req.body;
    const corrente = parseFloat(payload.corrente ?? payload.energia ?? payload.valor_energia);
    const umidade = parseFloat(payload.umidade ?? payload.agua ?? payload.valor_agua);

    if (!isNaN(corrente)) await registrarLeituraReal('consumo_energia', corrente);
    if (!isNaN(umidade)) await registrarLeituraReal('consumo_agua', umidade);

    console.log(`[WOKWI REAL] Energia: ${corrente} A | Agua/Umidade: ${umidade} %`);
    res.status(200).json({ status: 'ok', mensagem: 'Leitura real salva' });
  } catch (erro) {
    res.status(500).json({ status: 'erro', detalhes: erro.message });
  }
});

// Rota 2: Entrega os blocos 'real' e 'simulacao'
app.get('/api/dados', (req, res) => {
  db.all(`SELECT valor_leitura, horario FROM consumo_energia ORDER BY id DESC LIMIT 15`, [], (errE, listaE) => {
    if (errE) return res.status(500).json({ erro: errE.message });

    db.all(`SELECT valor_leitura, horario FROM consumo_agua ORDER BY id DESC LIMIT 15`, [], (errA, listaA) => {
      if (errA) return res.status(500).json({ erro: errA.message });

      const realEnergia = listaE.length > 0 ? listaE[0].valor_leitura : 0;
      const realAgua = listaA.length > 0 ? listaA[0].valor_leitura : 0;

      res.json({
        limites: { energia: LIMITE_ENERGIA, agua: LIMITE_AGUA },
        real: {
          energia: realEnergia,
          agua: realAgua,
          alertaEnergia: realEnergia > LIMITE_ENERGIA,
          alertaAgua: realAgua > LIMITE_AGUA,
          historicoEnergia: listaE.reverse(),
          historicoAgua: listaA.reverse()
        },
        simulacao: {
          energia: estadoSimulacao.energiaAtual,
          agua: estadoSimulacao.aguaAtual,
          alertaEnergia: estadoSimulacao.energiaAtual > LIMITE_ENERGIA,
          alertaAgua: estadoSimulacao.aguaAtual > LIMITE_AGUA,
          historicoEnergia: estadoSimulacao.historicoEnergia,
          historicoAgua: estadoSimulacao.historicoAgua
        }
      });
    });
  });
});

// Calculo combinado: Energia (kWh e R$) + Agua (Litros, m3 e R$) + Total Geral
function montarProjecao(baseCorrente, baseAgua, dias, rotuloOrigem) {
  const descricaoPeriodo = dias === 30 ? '1 Mes (30 dias)' : '1 Semana (7 dias)';

  // 1. Calculo Eletrico
  const potenciaWatts = baseCorrente * TENSAO_REDE;
  const kwhProjetado = Number(((potenciaWatts * 24 * dias) / 1000).toFixed(2));
  const custoEnergia = Number((kwhProjetado * TARIFA_KWH).toFixed(2));

  // 2. Calculo Hidrico (Base: 100% de fluxo/umidade = 12 L/h)
  const litrosEstimados = Number(((baseAgua / 100) * 12 * 24 * dias).toFixed(1));
  const metrosCubicos = Number((litrosEstimados / 1000).toFixed(3));
  const custoAgua = Number((metrosCubicos * TARIFA_M3_AGUA).toFixed(2));

  // 3. Custo Total Combinado
  const custoTotalCombinado = Number((custoEnergia + custoAgua).toFixed(2));

  let classificacaoRisco = 'CONTROLADO (Dentro da faixa operacional segura)';
  if (baseCorrente > LIMITE_ENERGIA && baseAgua > LIMITE_AGUA) {
    classificacaoRisco = 'CRITICO DUPLO (Sobrecarga Eletrica + Anomalia Hidrica)';
  } else if (baseCorrente > LIMITE_ENERGIA) {
    classificacaoRisco = 'ALTO RISCO ELETRICO (Corrente acima de 5.0 A)';
  } else if (baseAgua > LIMITE_AGUA) {
    classificacaoRisco = 'ALTO RISCO HIDRICO (Umidade/Fluxo acima de 70.0%)';
  }

  return {
    origem: rotuloOrigem,
    periodo: descricaoPeriodo,
    correnteBase: Number(baseCorrente.toFixed(2)),
    aguaBase: Number(baseAgua.toFixed(2)),
    potenciaWatts: Number(potenciaWatts.toFixed(1)),
    kwhProjetado,
    custoEnergia,
    litrosEstimados,
    metrosCubicos,
    custoAgua,
    custoTotalCombinado,
    classificacaoRisco
  };
}

// Rota 3: Controla Simulacao e Projecoes Combinadas
app.post('/api/simular', (req, res) => {
  const { tipo, origem } = req.body;
  const carimbo = gerarCarimboTempo();

  if (tipo === 'anomalia') {
    const picoCorrente = Number((95.0 + Math.random() * 125.0).toFixed(2));
    const vazamentoAgua = Number((78.0 + Math.random() * 21.0).toFixed(2));

    estadoSimulacao.energiaAtual = picoCorrente;
    estadoSimulacao.aguaAtual = vazamentoAgua;
    estadoSimulacao.historicoEnergia.push({ valor_leitura: picoCorrente, horario: carimbo });
    estadoSimulacao.historicoAgua.push({ valor_leitura: vazamentoAgua, horario: carimbo });

    if (estadoSimulacao.historicoEnergia.length > 15) estadoSimulacao.historicoEnergia.shift();
    if (estadoSimulacao.historicoAgua.length > 15) estadoSimulacao.historicoAgua.shift();

    return res.json({
      mensagem: 'Anomalia gerada na simulacao.',
      energiaSimulada: picoCorrente,
      aguaSimulada: vazamentoAgua
    });
  }

  if (tipo === 'resetar') {
    const normalE = Number((1.8 + Math.random() * 2.0).toFixed(2));
    const normalA = Number((32.0 + Math.random() * 18.0).toFixed(2));

    estadoSimulacao.energiaAtual = normalE;
    estadoSimulacao.aguaAtual = normalA;
    estadoSimulacao.historicoEnergia.push({ valor_leitura: normalE, horario: carimbo });
    estadoSimulacao.historicoAgua.push({ valor_leitura: normalA, horario: carimbo });

    return res.json({ mensagem: 'Simulacao normalizada.' });
  }

  const dias = tipo === 'mes' ? 30 : 7;

  if (origem === 'simulacao') {
    return res.json(
      montarProjecao(
        estadoSimulacao.energiaAtual,
        estadoSimulacao.aguaAtual,
        dias,
        'Ambiente de Simulacao (Valor Ativo)'
      )
    );
  }

  db.get(
    `SELECT (SELECT valor_leitura FROM consumo_energia ORDER BY id DESC LIMIT 1) as ultima, AVG(valor_leitura) as media FROM consumo_energia`,
    [],
    (err1, rowE) => {
      db.get(
        `SELECT (SELECT valor_leitura FROM consumo_agua ORDER BY id DESC LIMIT 1) as ultima, AVG(valor_leitura) as media FROM consumo_agua`,
        [],
        (err2, rowA) => {
          const baseE = rowE?.ultima ?? rowE?.media ?? 0;
          const baseA = rowA?.ultima ?? rowA?.media ?? 0;
          return res.json(
            montarProjecao(baseE, baseA, dias, 'Leitura Real do Sensor (Wokwi / SQLite)')
          );
        }
      );
    }
  );
});

// Rota 4: Relatorio estatistico dos dados reais
app.get('/api/relatorio', (req, res) => {
  const consultaEnergia = `
    SELECT COUNT(*) as total, AVG(valor_leitura) as media, MAX(valor_leitura) as pico,
    SUM(CASE WHEN valor_leitura > ${LIMITE_ENERGIA} THEN 1 ELSE 0 END) as excedentes
    FROM consumo_energia`;

  const consultaAgua = `
    SELECT COUNT(*) as total, AVG(valor_leitura) as media, MAX(valor_leitura) as pico,
    SUM(CASE WHEN valor_leitura > ${LIMITE_AGUA} THEN 1 ELSE 0 END) as excedentes
    FROM consumo_agua`;

  db.get(consultaEnergia, [], (err1, dadosE) => {
    db.get(consultaAgua, [], (err2, dadosA) => {
      res.json({
        geradoEm: gerarCarimboTempo(),
        limites: { energia: LIMITE_ENERGIA, agua: LIMITE_AGUA },
        energia: {
          totalLeituras: dadosE?.total || 0,
          media: Number((dadosE?.media || 0).toFixed(2)),
          picoMaximo: Number((dadosE?.pico || 0).toFixed(2)),
          anomaliasDetectadas: dadosE?.excedentes || 0
        },
        agua: {
          totalLeituras: dadosA?.total || 0,
          media: Number((dadosA?.media || 0).toFixed(2)),
          picoMaximo: Number((dadosA?.pico || 0).toFixed(2)),
          anomaliasDetectadas: dadosA?.excedentes || 0
        }
      });
    });
  });
});

// Rota 5: Limpar todos os registros da sessao atual (Real e Simulacao)
app.post('/api/limpar', (req, res) => {
  db.serialize(() => {
    db.run(`DELETE FROM consumo_energia`);
    db.run(`DELETE FROM consumo_agua`);
  });

  estadoSimulacao = {
    energiaAtual: 0,
    aguaAtual: 0,
    historicoEnergia: [],
    historicoAgua: []
  };

  console.log('[SISTEMA] Todos os dados foram zerados pelo operador.');
  res.json({ status: 'ok', mensagem: 'Dados zerados com sucesso.' });
});

app.listen(PORTA, '0.0.0.0', () => {
  console.log(`[SERVIDOR] Ativo em http://localhost:${PORTA}`);
});